/**
 * Executor do sandbox — processo SEPARADO da API, rodando como usuário próprio (ex.: ximport-runner) no HOST da VM,
 * com Podman rootless. Nunca dentro do contêiner do XImport; nunca com socket Docker. Não acessa o banco.
 *   node scripts/runner.ts doctor     verifica Podman, rootless, imagem, diretórios
 *   node scripts/runner.ts selftest   autoteste de isolamento com contêineres reais (rede, FS, caps, memória, PIDs, tempo)
 *   node scripts/runner.ts once       processa os jobs pendentes e sai
 *   node scripts/runner.ts watch      laço contínuo com batimento (heartbeat)
 * Configuração: XIMPORT_DATA_DIR (obrigatório), XIMPORT_RUNNER_IMAGE (imagem fixada, de preferência por digest),
 * XIMPORT_RUNNER_REGISTRY_NETWORK (opcional: rede ximport-* com proxy de registro npm; ausente = sem rede).
 */
import { readFileSync } from 'node:fs';
import { mkdir, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { SandboxRunner, STATIC_SERVER } from '../sandbox/runner.ts';
import { PodmanBackend } from '../sandbox/podman.ts';
import { claimNext, spoolDirs, writeAtomic, type JobResult } from '../sandbox/spool.ts';
import { BUILD_IMAGE } from '../adapt/readiness.ts';

const version = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const dataDir = process.env.XIMPORT_DATA_DIR;
if (!dataDir || !path.isAbsolute(dataDir)) { console.error('Defina XIMPORT_DATA_DIR (caminho absoluto do diretório de dados do XImport).'); process.exit(2); }
const image = process.env.XIMPORT_RUNNER_IMAGE || BUILD_IMAGE;
const backend = new PodmanBackend();
const runner = new SandboxRunner({ dataDir, image, version, backend, registryNetwork: process.env.XIMPORT_RUNNER_REGISTRY_NETWORK || null });
const d = spoolDirs(dataDir);
const log = (m: string) => process.stdout.write(`${new Date().toISOString()} ${m}\n`);

async function failResult(id: number, message: string): Promise<void> {
  const at = new Date().toISOString();
  const r: JobResult = { v: 1, id, kind: 'build', mode: 'simulate', state: 'failed', verified: false, summary: message.slice(0, 500), phases: [], checks: [{ id: 'runner', ok: false, detail: message.slice(0, 500) }], artifact: null, release: null, evidenceSha256: null, runner: { version, podman: null, rootless: null }, startedAt: at, finishedAt: at };
  await writeAtomic(path.join(d.results, `${id}.json`), r);
}

/** Jobs assumidos sem resultado = executor caiu no meio: registra falha (nunca reexecuta sozinho). */
async function recover(): Promise<void> {
  let names: string[] = [];
  try { names = (await readdir(d.claimed)).filter((n) => /^\d+\.json$/.test(n)); } catch { return; }
  for (const n of names) {
    try { await access(path.join(d.results, n)); } catch {
      const id = parseInt(n);
      // O contêiner da aplicação NÃO é removido: pode estar servindo a release anterior; o operador decide o rollback.
      await backend.remove(`ximport-job${id}-install`).catch(() => {}); await backend.remove(`ximport-job${id}-build`).catch(() => {}); await backend.remove(`ximport-job${id}-test`).catch(() => {});
      await failResult(id, 'Interrompido: o executor foi reiniciado durante o job. Confira o estado da aplicação e solicite novamente (ou um rollback).');
      log(`job ${id}: marcado como interrompido`);
    }
  }
}

async function processPending(): Promise<number> {
  let n = 0;
  for (;;) {
    const c = await claimNext(dataDir!);
    if (!c) return n;
    n++;
    if (!c.job) { await failResult(c.id, `Pedido recusado pelo executor: ${c.error}`); log(`job ${c.id}: recusado (${c.error})`); continue; }
    log(`job ${c.id}: ${c.job.kind} (${c.job.mode}) ${c.job.project}`);
    const r = await runner.runJob(c.job);
    log(`job ${c.id}: ${r.state}${r.verified ? ' (verificado)' : ''} — ${r.summary}`);
  }
}

async function heartbeat(): Promise<void> {
  const i = await backend.info().catch(() => ({ podman: null, rootless: null }));
  await writeAtomic(d.heartbeat, { at: new Date().toISOString(), version, podman: i.podman, rootless: i.rootless, pid: process.pid });
}

const cmd = process.argv[2];
for (const dir of [d.jobs, d.claimed, d.results, d.runs, d.artifacts, d.releases]) await mkdir(dir, { recursive: true, mode: 0o770 });

if (cmd === 'doctor') {
  const i = await backend.info();
  const img = i.podman ? await backend.imagePresent(image) : false;
  const rows: [string, boolean, string][] = [
    ['Podman instalado', !!i.podman, i.podman ?? 'não encontrado (apt install podman)'],
    ['Modo rootless', i.rootless === true, i.rootless === true ? 'sim' : 'execute como usuário comum, não como root'],
    ['Imagem de build presente', img, img ? image : `podman pull ${image}`],
    ['Servidor estático', true, STATIC_SERVER],
    ['Diretório de dados', true, dataDir],
  ];
  for (const [k, ok, v] of rows) log(`${ok ? 'OK  ' : 'FALHA'} ${k}: ${v}`);
  process.exit(rows.every((r) => r[1]) ? 0 : 1);
} else if (cmd === 'selftest') {
  const res = await runner.selftest();
  for (const r of res) log(`${r.ok ? 'OK  ' : 'FALHA'} ${r.label}: ${r.detail}`);
  await writeAtomic(path.join(d.root, 'selftest.json'), { at: new Date().toISOString(), version, image, results: res });
  process.exit(res.every((r) => r.ok) ? 0 : 1);
} else if (cmd === 'once') {
  await recover(); await heartbeat();
  log(`${await processPending()} job(s) processado(s).`);
} else if (cmd === 'watch') {
  await recover();
  for (const r of await runner.restoreReleases()) log(`release ${r.project}: ${r.ok ? 'restaurada' : 'FALHA'} — ${r.detail}`);
  let stop = false;
  process.on('SIGTERM', () => { stop = true; }); process.on('SIGINT', () => { stop = true; });
  log(`executor ${version} observando ${d.jobs} (imagem ${image})`);
  while (!stop) { await heartbeat(); await processPending(); await new Promise((r) => setTimeout(r, 3000)); }
} else {
  console.error('Uso: node scripts/runner.ts doctor|selftest|once|watch'); process.exit(2);
}
