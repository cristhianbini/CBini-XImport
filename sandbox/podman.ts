/**
 * Backend REAL do sandbox: Podman rootless via linha de comando (sem daemon, sem socket). Usado só pelo executor
 * separado (scripts/runner.ts) — a API nunca importa este módulo (regra em tests/arch).
 * Argumentos vêm SEMPRE de buildRunArgs (política) — nunca de texto livre; spawn sem shell.
 */
import { spawn } from 'node:child_process';
import type { Backend, ExecResult } from './runner.ts';

const CAP = 1_000_000;

function exec(bin: string, args: string[], timeoutMs: number): Promise<ExecResult> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/tmp', XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR ?? '', LANG: 'C.UTF-8' } });
    let stdout = '', stderr = '', timedOut = false;
    const take = (cur: string, c: Buffer) => (cur.length < CAP ? cur + c.toString('utf8').slice(0, CAP - cur.length) : cur);
    child.stdout.on('data', (c: Buffer) => { stdout = take(stdout, c); });
    child.stderr.on('data', (c: Buffer) => { stderr = take(stderr, c); });
    const t = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(t); resolve({ exitCode: null, stdout, stderr: `${stderr}\n${e.message}`, timedOut }); });
    child.on('close', (code) => { clearTimeout(t); resolve({ exitCode: code, stdout, stderr, timedOut }); });
  });
}

export class PodmanBackend implements Backend {
  readonly id = 'podman';
  private readonly bin: string;
  constructor(bin = 'podman') { this.bin = bin; }

  async info(): Promise<{ podman: string | null; rootless: boolean | null }> {
    const v = await exec(this.bin, ['version', '--format', '{{.Client.Version}}'], 15_000);
    if (v.exitCode !== 0) return { podman: null, rootless: null };
    const r = await exec(this.bin, ['info', '--format', '{{.Host.Security.Rootless}}'], 15_000);
    return { podman: v.stdout.trim().slice(0, 40), rootless: r.exitCode === 0 ? r.stdout.trim() === 'true' : null };
  }

  async run(args: string[], opts: { timeoutMs: number; name: string }): Promise<ExecResult> {
    if (args[0] !== 'run') throw new Error('Somente "podman run" montado pela política é aceito.');
    const r = await exec(this.bin, args, opts.timeoutMs);
    if (r.timedOut) await exec(this.bin, ['kill', opts.name], 15_000); // o processo do cliente morreu; garante que o contêiner também
    return r;
  }

  async remove(name: string): Promise<void> {
    if (!/^ximport-[a-z0-9-]{1,70}$/.test(name)) throw new Error('Nome de contêiner inválido.');
    await exec(this.bin, ['rm', '--force', '--ignore', '--time', '5', name], 30_000);
  }

  async imagePresent(image: string): Promise<boolean> { return (await exec(this.bin, ['image', 'exists', image], 15_000)).exitCode === 0; }
}
