/**
 * Executor de jobs do sandbox (processo SEPARADO da API — scripts/runner.ts). Usa um Backend (Podman rootless real ou
 * gravador nos testes). Modo 'simulate' registra exatamente os comandos que seriam executados, sem executá-los.
 * O resultado só é "verificado" quando o PRÓPRIO executor confere as evidências: saída do build presente e íntegra,
 * sem script da plataforma de origem, sem credenciais no bundle, artefato imutável com hash; na implantação, health check
 * que confirma o hash do artefato servido. Falha de health check → rollback automático para a release anterior.
 */
import { mkdir, readFile, writeFile, rm, lstat, readdir, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifySnapshot, createWorkcopy, promoteSnapshot, sha256File, type ManifestFile } from '../safe/index.ts';
import { scanSecrets } from '../scan/secrets.ts';
import { buildRunArgs, safeRelative, DEFAULT_LIMITS, MAX_LIMITS, type ContainerSpec, type PolicyConfig } from './policy.ts';
import { selftestProbes } from './selftest.ts';
import { spoolDirs, writeAtomic, type JobRequest, type JobResult, type PhaseResult, type CheckResult } from './spool.ts';

export interface ExecResult { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean }
export interface Backend {
  readonly id: string;
  info(): Promise<{ podman: string | null; rootless: boolean | null }>;
  run(args: string[], opts: { timeoutMs: number; name: string }): Promise<ExecResult>;
  /** Remove o contêiner (parado ou não). Idempotente. */
  remove(name: string): Promise<void>;
}
export interface RunnerConfig {
  dataDir: string; image: string; version: string; backend: Backend;
  /** Rede nomeada do operador com proxy de registro npm (allowlist). Ausente ⇒ instalação sem rede. */
  registryNetwork?: string | null;
  timeouts?: { installMs: number; buildMs: number; testMs: number };
  health?: { attempts: number; intervalMs: number; fetchImpl?: typeof fetch };
}

export const STATIC_SERVER = fileURLToPath(new URL('./static-server.mjs', import.meta.url));
const PLATFORM_MARKERS = /cdn\.gpteng\.co|gptengineer\.js|lovable-tagger/;
const now = () => new Date().toISOString();
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function listTree(root: string, rel = ''): Promise<ManifestFile[]> {
  const out: ManifestFile[] = [];
  for (const n of (await readdir(path.join(root, rel))).sort()) {
    const r = rel ? `${rel}/${n}` : n;
    const st = await lstat(path.join(root, r));
    if (st.isDirectory()) out.push(...await listTree(root, r));
    else if (st.isFile() && st.nlink === 1) out.push({ path: r, size: st.size, sha256: await sha256File(path.join(root, r)) });
    else throw new Error(`Entrada não permitida na saída do build: ${r}`);
  }
  return out;
}

export class SandboxRunner {
  private readonly c: RunnerConfig;
  private readonly d: ReturnType<typeof spoolDirs>;
  constructor(c: RunnerConfig) { this.c = c; this.d = spoolDirs(c.dataDir); }

  private policy(extraRoots: string[] = []): PolicyConfig {
    return { allowedRoots: [this.d.runs, this.d.artifacts, path.dirname(STATIC_SERVER), ...extraRoots], allowedImages: [this.c.image], maxLimits: MAX_LIMITS };
  }

  private async phase(job: JobRequest, name: string, spec: ContainerSpec, timeoutMs: number, logDir: string): Promise<PhaseResult> {
    const argv = buildRunArgs(spec, this.policy());
    if (job.mode === 'simulate') return { name, argv, exitCode: null, durationMs: 0, timedOut: false, logFile: null, logSha256: null, simulated: true };
    const t0 = Date.now();
    const r = await this.c.backend.run(argv, { timeoutMs, name: spec.name });
    await this.c.backend.remove(spec.name);
    const log = `$ podman ${argv.join(' ')}\n\n--- stdout ---\n${r.stdout}\n--- stderr ---\n${r.stderr}\n--- exit ${r.exitCode}${r.timedOut ? ' (TEMPO ESGOTADO)' : ''} ---\n`;
    const logFile = path.join(logDir, `${name}.log`);
    await writeFile(logFile, log, { mode: 0o640 });
    return { name, argv, exitCode: r.exitCode, durationMs: Date.now() - t0, timedOut: r.timedOut, logFile: path.relative(this.d.runs, logFile), logSha256: sha(log), simulated: false };
  }

  async runJob(job: JobRequest): Promise<JobResult> {
    const startedAt = now();
    const info = await this.c.backend.info().catch(() => ({ podman: null, rootless: null }));
    const runDir = path.join(this.d.runs, String(job.id));
    await rm(runDir, { recursive: true, force: true });
    await mkdir(path.join(runDir, 'logs'), { recursive: true, mode: 0o770 });
    const base = { v: 1 as const, id: job.id, kind: job.kind, mode: job.mode, runner: { version: this.c.version, ...info }, startedAt };
    let partial: Omit<JobResult, keyof typeof base | 'finishedAt' | 'evidenceSha256'>;
    try {
      if (job.mode === 'apply' && info.rootless !== true) throw new Error('Execução real exige Podman em modo rootless (verifique `podman info`).');
      partial = job.kind === 'build' ? await this.build(job, runDir) : await this.deploy(job, runDir);
    } catch (e) {
      partial = { state: 'failed', verified: false, summary: (e as Error).message.slice(0, 500), phases: [], checks: [{ id: 'runner', ok: false, detail: (e as Error).message.slice(0, 500) }], artifact: null, release: null };
    }
    const result: JobResult = { ...base, ...partial, finishedAt: now(), evidenceSha256: null };
    const evidence = JSON.stringify({ job, result }, null, 2);
    await writeFile(path.join(runDir, 'evidence.json'), evidence, { mode: 0o640 });
    result.evidenceSha256 = sha(evidence);
    await writeAtomic(path.join(this.d.results, `${job.id}.json`), result);
    return result;
  }

  private async build(job: JobRequest, runDir: string) {
    const adapted = path.join(this.c.dataDir, 'adapted', job.adaptationHash);
    await verifySnapshot(adapted);
    const work = path.join(runDir, 'work');
    await createWorkcopy(adapted, work);
    const outRel = safeRelative(job.plan.outputDir);
    const t = this.c.timeouts ?? { installMs: 10 * 60_000, buildMs: 10 * 60_000, testMs: 10 * 60_000 };
    const common = (phase: string, network: ContainerSpec['network'], command: string[]): ContainerSpec => ({
      name: `ximport-job${job.id}-${phase}`, image: this.c.image, command, workdir: '/work', network,
      mounts: [{ host: work, container: '/work', readonly: false }],
      env: { CI: '1', HOME: '/tmp', npm_config_cache: '/tmp/npm-cache', npm_config_update_notifier: 'false', NODE_ENV: phase === 'install' ? 'development' : 'production' },
      limits: DEFAULT_LIMITS,
    });
    const phases: PhaseResult[] = [];
    const steps: [string, ContainerSpec, number][] = [
      ['install', common('install', this.c.registryNetwork ? { named: this.c.registryNetwork } : 'none', ['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund']), t.installMs],
      ['build', common('build', 'none', ['npm', 'run', 'build', ...(job.plan.viteBase ? ['--', '--base=./'] : [])]), t.buildMs],
      ...(job.plan.hasTests ? [['test', common('test', 'none', ['npm', 'test']), t.testMs] as [string, ContainerSpec, number]] : []),
    ];
    for (const [name, spec, ms] of steps) {
      const p = await this.phase(job, name, spec, ms, path.join(runDir, 'logs'));
      phases.push(p);
      if (!p.simulated && (p.exitCode !== 0 || p.timedOut)) {
        await rm(work, { recursive: true, force: true });
        return { state: 'failed' as const, verified: false, summary: `Fase "${name}" falhou (saída ${p.exitCode}${p.timedOut ? ', tempo esgotado' : ''}). Veja o log.`, phases, checks: [{ id: `phase:${name}`, ok: false, detail: `exit ${p.exitCode}` }], artifact: null, release: null };
      }
    }
    if (job.mode === 'simulate') {
      await rm(work, { recursive: true, force: true });
      return { state: 'succeeded' as const, verified: false, summary: `SIMULAÇÃO: ${phases.length} fase(s) planejada(s); nada foi executado.`, phases, checks: [], artifact: null, release: null };
    }
    // Verificações do executor (independentes do código de saída).
    const checks: CheckResult[] = phases.map((p) => ({ id: `phase:${p.name}`, ok: p.exitCode === 0 && !p.timedOut, detail: `exit ${p.exitCode} em ${p.durationMs} ms` }));
    const out = path.join(work, outRel);
    let files: ManifestFile[] = [];
    try { const st = await lstat(out); if (!st.isDirectory()) throw new Error('não é diretório'); files = await listTree(out); checks.push({ id: 'output', ok: files.length > 0, detail: `${files.length} arquivo(s) em ${outRel}/` }); }
    catch (e) { checks.push({ id: 'output', ok: false, detail: `Saída ${outRel}/ ausente ou inválida: ${(e as Error).message}` }); }
    const hasIndex = files.some((f) => f.path === 'index.html');
    checks.push({ id: 'index', ok: hasIndex, detail: hasIndex ? 'index.html presente' : 'index.html ausente na saída' });
    const texts = new Map<string, string>();
    for (const f of files) if (/\.(html|js|mjs|css|json|txt|map)$/.test(f.path) && f.size < 5_000_000) texts.set(f.path, await readFile(path.join(out, f.path), 'utf8'));
    const platform = [...texts].filter(([, t]) => PLATFORM_MARKERS.test(t)).map(([p]) => p);
    checks.push({ id: 'platform', ok: platform.length === 0, detail: platform.length ? `Resíduos da plataforma de origem: ${platform.join(', ')}` : 'Nenhum resíduo da plataforma de origem' });
    const leaks = scanSecrets(texts).filter((f) => f.severity === 'critical' || f.severity === 'high');
    checks.push({ id: 'secrets', ok: leaks.length === 0, detail: leaks.length ? `${leaks.length} possível(is) credencial(is) no bundle: ${leaks.slice(0, 5).map((f) => `${f.file}:${f.line}`).join(', ')}` : 'Nenhuma credencial detectada no bundle' });
    const total = files.reduce((n, f) => n + f.size, 0);
    checks.push({ id: 'size', ok: total < 200 * 1024 * 1024, detail: `${(total / 1048576).toFixed(2)} MiB` });
    const ok = checks.every((c) => c.ok);
    let artifact: JobResult['artifact'] = null;
    if (ok) {
      const tmp = path.join(runDir, 'artifact');
      await cp(out, tmp, { recursive: true, verbatimSymlinks: true, errorOnExist: true });
      const snap = await promoteSnapshot(tmp, this.d.artifacts, await listTree(tmp));
      artifact = { hash: snap.id, files: snap.manifest.files.length, totalBytes: snap.manifest.totalBytes };
    }
    await rm(work, { recursive: true, force: true });
    return { state: ok ? 'succeeded' as const : 'failed' as const, verified: ok, summary: ok ? `Build verificado: ${files.length} arquivo(s), artefato ${artifact!.hash.slice(0, 12)}.` : `Build concluído, mas reprovado na verificação: ${checks.filter((c) => !c.ok).map((c) => c.id).join(', ')}.`, phases, checks, artifact, release: null };
  }

  /** Autoteste de isolamento com contêineres reais (mesma política dos builds). */
  async selftest(): Promise<{ id: string; label: string; ok: boolean; detail: string }[]> {
    const info = await this.c.backend.info();
    if (info.rootless !== true) return [{ id: 'rootless', label: 'Podman rootless', ok: false, detail: info.podman ? 'Podman não está em modo rootless.' : 'Podman não encontrado.' }];
    const work = path.join(this.d.runs, `selftest-${Date.now()}`);
    await mkdir(work, { recursive: true, mode: 0o770 });
    const out = [];
    try {
      for (const p of selftestProbes(work, this.c.image)) {
        await this.c.backend.remove(p.spec.name);
        const r = await this.c.backend.run(buildRunArgs(p.spec, this.policy()), { timeoutMs: p.timeoutMs, name: p.spec.name });
        await this.c.backend.remove(p.spec.name);
        out.push({ id: p.id, label: p.label, ...p.evaluate(r) });
      }
    } finally { await rm(work, { recursive: true, force: true }); }
    return out;
  }

  /** Releases por projeto: histórico com o artefato de cada implantação; rollback = voltar a servir um artefato anterior (imutável). */
  private releasesFile(project: string) { return path.join(this.d.releases, `${project}.json`); }
  private async releases(project: string): Promise<{ current: string | null; port?: number; history: { artifactHash: string; jobId: number; at: string }[] }> {
    try { return JSON.parse(await readFile(this.releasesFile(project), 'utf8')); } catch { return { current: null, history: [] }; }
  }

  /**
   * Reconciliação (início do executor, ex.: após reboot da VM): volta a servir a release VIGENTE de cada projeto e
   * confirma pelo health check. Nunca escolhe outra versão sozinho; falhas ficam no log para o operador decidir.
   */
  async restoreReleases(): Promise<{ project: string; ok: boolean; detail: string }[]> {
    const out: { project: string; ok: boolean; detail: string }[] = [];
    let names: string[] = [];
    try { names = (await readdir(this.d.releases)).filter((n) => /^[a-z0-9][a-z0-9-]{0,63}\.json$/.test(n)); } catch { return out; }
    for (const n of names) {
      const project = n.slice(0, -5);
      const rel = await this.releases(project);
      if (!rel.current || !rel.port) continue;
      try {
        await verifySnapshot(path.join(this.d.artifacts, rel.current));
        const job = { project, port: rel.port } as JobRequest;
        const spec = this.serveSpec(job, rel.current);
        await this.c.backend.remove(spec.name);
        const r = await this.c.backend.run(buildRunArgs(spec, this.policy()), { timeoutMs: 60_000, name: spec.name });
        const hc = r.exitCode === 0 ? await this.health(job, rel.current) : { ok: false, detail: `contêiner não iniciou (exit ${r.exitCode})` };
        out.push({ project, ok: hc.ok, detail: hc.detail });
      } catch (e) { out.push({ project, ok: false, detail: (e as Error).message }); }
    }
    return out;
  }

  private serveSpec(job: JobRequest, artifactHash: string): ContainerSpec {
    return {
      name: `ximport-app-${job.project}`, image: this.c.image, command: ['node', '/srv/static-server.mjs'], workdir: '/srv', network: 'pasta', detach: true,
      publish: { hostPort: job.port, containerPort: 8080 },
      mounts: [{ host: path.join(this.d.artifacts, artifactHash, 'tree'), container: '/site', readonly: true }, { host: STATIC_SERVER, container: '/srv/static-server.mjs', readonly: true }],
      env: { XIMPORT_ARTIFACT: artifactHash, PORT: '8080', SITE_DIR: '/site' }, limits: { memoryMb: 128, cpus: 0.5, pids: 64, tmpfsMb: 16 },
    };
  }

  private async health(job: JobRequest, artifactHash: string): Promise<CheckResult> {
    const h = this.c.health ?? { attempts: 20, intervalMs: 500 };
    const f = h.fetchImpl ?? fetch;
    let last = 'sem resposta';
    for (let i = 0; i < h.attempts; i++) {
      try {
        const r = await f(`http://127.0.0.1:${job.port}/__ximport/health`, { signal: AbortSignal.timeout(2000), redirect: 'error' });
        const b = await r.json() as { ok?: boolean; artifact?: string };
        if (r.ok && b.ok && b.artifact === artifactHash) {
          const page = await f(`http://127.0.0.1:${job.port}/`, { signal: AbortSignal.timeout(2000), redirect: 'error' });
          const html = await page.text();
          if (page.ok && /<html/i.test(html)) return { id: 'health', ok: true, detail: `Servindo o artefato ${artifactHash.slice(0, 12)} em 127.0.0.1:${job.port} (página inicial HTTP ${page.status}).` };
          last = `página inicial HTTP ${page.status}`;
        } else last = `health HTTP ${r.status}, artefato ${String(b.artifact ?? '?').slice(0, 12)}`;
      } catch (e) { last = (e as Error).message; }
      await sleep(h.intervalMs);
    }
    return { id: 'health', ok: false, detail: `Health check falhou: ${last}` };
  }

  private async deploy(job: JobRequest, runDir: string) {
    const rel = await this.releases(job.project);
    const target = job.kind === 'deploy' ? job.artifactHash! : job.artifactHash ?? [...rel.history].reverse().find((h) => h.artifactHash !== rel.current)?.artifactHash ?? null;
    if (!target) throw new Error('Não há release anterior para o rollback.');
    const verified = await verifySnapshot(path.join(this.d.artifacts, target));
    const spec = this.serveSpec(job, target);
    const phases: PhaseResult[] = [];
    const url = `http://127.0.0.1:${job.port}/`;
    const previous = rel.current;
    if (job.mode === 'simulate') {
      phases.push({ name: 'stop-previous', argv: ['rm', '--force', '--ignore', spec.name], exitCode: null, durationMs: 0, timedOut: false, logFile: null, logSha256: null, simulated: true });
      phases.push(await this.phase(job, 'start', spec, 60_000, path.join(runDir, 'logs')));
      return { state: 'succeeded' as const, verified: false, summary: `SIMULAÇÃO: serviria o artefato ${target.slice(0, 12)} (${verified.files.length} arquivo(s)) em ${url}; release atual: ${previous?.slice(0, 12) ?? 'nenhuma'}.`, phases, checks: [], artifact: null, release: { artifactHash: target, url, previous, rolledBack: false } };
    }
    await this.c.backend.remove(spec.name);
    const start = async (hash: string) => {
      const s = this.serveSpec(job, hash);
      const argv = buildRunArgs(s, this.policy());
      const t0 = Date.now();
      const r = await this.c.backend.run(argv, { timeoutMs: 60_000, name: s.name });
      const log = `$ podman ${argv.join(' ')}\n${r.stdout}\n${r.stderr}\nexit ${r.exitCode}\n`;
      const logFile = path.join(runDir, 'logs', `start-${hash.slice(0, 12)}.log`);
      await writeFile(logFile, log, { mode: 0o640 });
      phases.push({ name: `start ${hash.slice(0, 12)}`, argv, exitCode: r.exitCode, durationMs: Date.now() - t0, timedOut: r.timedOut, logFile: path.relative(this.d.runs, logFile), logSha256: sha(log), simulated: false });
      return r.exitCode === 0 ? this.health(job, hash) : { id: 'health', ok: false, detail: `Contêiner não iniciou (exit ${r.exitCode}).` };
    };
    const checks: CheckResult[] = [{ id: 'artifact', ok: true, detail: `Artefato íntegro (${verified.files.length} arquivo(s)).` }];
    const hc = await start(target);
    checks.push(hc);
    if (hc.ok) {
      rel.current = target; rel.port = job.port; rel.history.push({ artifactHash: target, jobId: job.id, at: now() });
      await writeAtomic(this.releasesFile(job.project), rel);
      return { state: 'succeeded' as const, verified: true, summary: `${job.kind === 'deploy' ? 'Implantado' : 'Rollback concluído'}: ${url} serve o artefato ${target.slice(0, 12)}.`, phases, checks, artifact: null, release: { artifactHash: target, url, previous, rolledBack: false } };
    }
    // Falhou: volta automaticamente para a release anterior (se houver) e registra.
    await this.c.backend.remove(spec.name);
    let rolledBack = false;
    if (previous) {
      const back = await start(previous);
      checks.push({ ...back, id: 'auto-rollback', detail: `Rollback automático para ${previous.slice(0, 12)}: ${back.detail}` });
      rolledBack = back.ok;
    }
    return { state: 'failed' as const, verified: false, summary: `Implantação reprovada no health check${rolledBack ? '; release anterior restaurada' : previous ? '; ATENÇÃO: rollback automático também falhou' : ''}.`, phases, checks, artifact: null, release: { artifactHash: target, url, previous, rolledBack } };
  }
}
