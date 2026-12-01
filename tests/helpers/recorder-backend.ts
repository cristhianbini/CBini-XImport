/**
 * Backend GRAVADOR do sandbox (somente testes): registra os comandos montados pela política e, no lugar do contêiner,
 * escreve arquivos SINTÉTICOS na cópia de trabalho. Nenhum código importado é executado.
 */
import { mkdir, writeFile, symlink } from 'node:fs/promises';
import path from 'node:path';
import type { Backend, ExecResult } from '../../sandbox/runner.ts';

export type Scenario = 'ok' | 'platform' | 'nodist' | 'secret' | 'testfail' | 'symlink' | 'hang';
export class RecorderBackend implements Backend {
  readonly id = 'recorder';
  runs: string[][] = []; removed: string[] = []; serving = new Map<number, string>();
  scenario: Scenario = 'ok';
  respond: ((name: string, args: string[]) => ExecResult | null) | null = null; rootless: boolean | null = true; failHealthFor = new Set<string>();
  async info() { return { podman: '5.0.0-recorder', rootless: this.rootless }; }
  async run(args: string[], o: { timeoutMs: number; name: string }): Promise<ExecResult> {
    this.runs.push(args);
    const custom = this.respond?.(o.name, args); if (custom) return custom;
    const work = /src=([^,]+),dst=\/work\b/.exec(args.join(' '))?.[1];
    const phase = o.name.split('-').at(-1);
    if (o.name.startsWith('ximport-app-')) {
      const art = args.find((a) => a.startsWith('--env=XIMPORT_ARTIFACT='))!.split('=')[2];
      const port = Number(/--publish=127\.0\.0\.1:(\d+):/.exec(args.join(' '))![1]);
      this.serving.set(port, art); this.ports.set(o.name, port); return { exitCode: 0, stdout: 'cid', stderr: '', timedOut: false };
    }
    if (phase === 'build' && work) {
      if (this.scenario === 'hang') return { exitCode: null, stdout: '', stderr: '', timedOut: true };
      if (this.scenario !== 'nodist') {
        await mkdir(path.join(work, 'dist'), { recursive: true });
        const html = this.scenario === 'platform' ? '<html><script src="https://cdn.gpteng.co/gptengineer.js"></script></html>' : '<html><body>ok</body></html>';
        await writeFile(path.join(work, 'dist/index.html'), html);
        await writeFile(path.join(work, 'dist/app.js'), this.scenario === 'secret' ? `const k = "AKIA${'Q'.repeat(16)}";` : 'console.log(1)');
        if (this.scenario === 'symlink') await symlink('/etc/passwd', path.join(work, 'dist/leak'));
      }
    }
    if (phase === 'test' && this.scenario === 'testfail') return { exitCode: 1, stdout: 'not ok 1', stderr: '', timedOut: false };
    return { exitCode: 0, stdout: `${phase} ok`, stderr: '', timedOut: false };
  }
  private ports = new Map<string, number>();
  async remove(name: string) { this.removed.push(name); const p = this.ports.get(name); if (p !== undefined) { this.serving.delete(p); this.ports.delete(name); } }
  fetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    const art = this.serving.get(Number(u.port));
    if (!art || this.failHealthFor.has(art)) throw new Error('ECONNREFUSED');
    return u.pathname === '/__ximport/health' ? new Response(JSON.stringify({ ok: true, artifact: art })) : new Response('<html>app</html>');
  };
}

