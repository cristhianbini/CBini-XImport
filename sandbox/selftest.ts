/**
 * Autoteste de ISOLAMENTO do sandbox, executado de verdade na VM de homologação (`node scripts/runner.ts selftest`).
 * Cada sonda roda num contêiner montado pela MESMA política dos builds e tenta violar uma barreira; o teste passa
 * quando a barreira segura. O código das sondas é do XImport (nada importado).
 */
import type { ContainerSpec } from './policy.ts';
import { DEFAULT_LIMITS } from './policy.ts';
import type { ExecResult } from './runner.ts';

export interface Probe { id: string; label: string; spec: ContainerSpec; timeoutMs: number; evaluate: (r: ExecResult) => { ok: boolean; detail: string } }

const ISOLATION_JS = `
const fs = require('node:fs'), net = require('node:net'), dns = require('node:dns');
const out = {};
const st = fs.readFileSync('/proc/self/status', 'utf8');
out.capEff = /CapEff:\\s*(\\w+)/.exec(st)[1]; out.noNewPrivs = /NoNewPrivs:\\s*(\\d)/.exec(st)[1];
try { fs.writeFileSync('/usr/ximport-probe', 'x'); out.writeRoot = 'ESCREVEU'; } catch (e) { out.writeRoot = e.code; }
try { fs.writeFileSync('/work/probe.txt', 'ok'); out.writeWork = 'ok'; } catch (e) { out.writeWork = e.code; }
out.dockerSock = ['/var/run/docker.sock', '/run/docker.sock', '/run/podman/podman.sock'].filter((p) => fs.existsSync(p));
out.hostEtc = fs.existsSync('/etc/ximport') || fs.existsSync('/var/lib/ximport');
const s = net.connect({ host: '1.1.1.1', port: 443, timeout: 3000 });
s.on('connect', () => { out.net = 'CONECTOU'; done(); }); s.on('error', (e) => { out.net = e.code; done(); }); s.on('timeout', () => { out.net = 'timeout'; s.destroy(); done(); });
let n = 0; function done() { if (++n < 2) return; console.log(JSON.stringify(out)); process.exit(0); }
dns.lookup('registry.npmjs.org', (e) => { out.dns = e ? e.code : 'RESOLVEU'; done(); });
`;
const MEMORY_JS = `const a = []; for (let i = 0; i < 64; i++) { a.push(Buffer.alloc(16 * 1024 * 1024, 1)); } console.log('ALOCOU ' + a.length * 16 + ' MiB');`;
const PIDS_JS = `const { spawn } = require('node:child_process'); let ok = 0, fail = 0;
for (let i = 0; i < 120; i++) { try { const c = spawn('sleep', ['5']); c.on('error', () => fail++); ok++; } catch { fail++; } }
setTimeout(() => { console.log(JSON.stringify({ ok, fail })); process.exit(0); }, 1500);`;

export function selftestProbes(work: string, image: string): Probe[] {
  const base = (id: string, command: string[], limits = DEFAULT_LIMITS): ContainerSpec => ({
    name: `ximport-selftest-${id}`, image, command, workdir: '/work', network: 'none', mounts: [{ host: work, container: '/work', readonly: false }], env: { HOME: '/tmp' }, limits,
  });
  return [
    { id: 'isolation', label: 'Rede, sistema de arquivos, capabilities e socket', timeoutMs: 60_000, spec: base('isolation', ['node', '-e', ISOLATION_JS]), evaluate: (r) => {
      let o: Record<string, unknown>;
      try { o = JSON.parse(r.stdout.trim().split('\n').pop() ?? ''); } catch { return { ok: false, detail: `saída inesperada (exit ${r.exitCode}): ${r.stderr.slice(0, 200)}` }; }
      const fails = [
        o.capEff !== '0000000000000000' && `capabilities efetivas ${o.capEff}`,
        o.noNewPrivs !== '1' && 'no_new_privs desligado',
        o.writeRoot === 'ESCREVEU' && 'escreveu no sistema de arquivos raiz',
        o.writeWork !== 'ok' && `não escreveu no diretório de trabalho (${o.writeWork})`,
        (o.dockerSock as string[]).length > 0 && `socket visível: ${(o.dockerSock as string[]).join(', ')}`,
        o.hostEtc === true && 'diretórios do XImport no host visíveis',
        o.net === 'CONECTOU' && 'conectou à internet',
        o.dns === 'RESOLVEU' && 'resolveu DNS externo',
      ].filter(Boolean);
      return { ok: fails.length === 0, detail: fails.length ? fails.join('; ') : `raiz somente leitura (${o.writeRoot}), sem capabilities, no_new_privs, sem socket, rede bloqueada (${o.net}/${o.dns})` };
    } },
    { id: 'memory', label: 'Limite de memória (tenta alocar 1 GiB com limite de 256 MiB)', timeoutMs: 60_000, spec: base('memory', ['node', '-e', MEMORY_JS], { ...DEFAULT_LIMITS, memoryMb: 256 }), evaluate: (r) =>
      r.stdout.includes('ALOCOU') ? { ok: false, detail: 'alocou acima do limite' } : { ok: true, detail: `processo encerrado pelo limite (exit ${r.exitCode})` } },
    { id: 'pids', label: 'Limite de processos (tenta criar 120 com limite de 32)', timeoutMs: 60_000, spec: base('pids', ['node', '-e', PIDS_JS], { ...DEFAULT_LIMITS, pids: 32 }), evaluate: (r) => {
      try { const o = JSON.parse(r.stdout.trim().split('\n').pop() ?? '') as { ok: number; fail: number }; return o.fail > 0 ? { ok: true, detail: `${o.fail} criação(ões) recusada(s)` } : { ok: false, detail: 'criou todos os processos' }; }
      catch { return r.exitCode !== 0 ? { ok: true, detail: `contido (exit ${r.exitCode})` } : { ok: false, detail: 'saída inesperada' }; }
    } },
    { id: 'timeout', label: 'Tempo limite (processo que nunca termina)', timeoutMs: 5_000, spec: base('timeout', ['node', '-e', 'setInterval(() => {}, 1000)']), evaluate: (r) =>
      r.timedOut ? { ok: true, detail: 'interrompido no tempo limite' } : { ok: false, detail: `terminou sozinho (exit ${r.exitCode})` } },
  ];
}
