/**
 * Fila em diretório entre a API e o executor (D40). A API nunca executa nada; o executor nunca acessa o banco.
 *   <data>/runner/jobs/<id>.json     pedido (gravado pela API, atômico: tmp + rename)
 *   <data>/runner/claimed/<id>.json  pedido assumido (rename atômico: só um executor pega)
 *   <data>/runner/results/<id>.json  resultado (gravado pelo executor)
 *   <data>/runner/runs/<id>/         logs + evidence.json
 *   <data>/runner/heartbeat.json     executor vivo (versão, Podman, rootless)
 * Os dois lados tratam o conteúdo do outro como NÃO CONFIÁVEL e validam tudo.
 */
import { mkdir, readFile, rename, writeFile, readdir, lstat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { safeRelative } from './policy.ts';

export type JobKind = 'build' | 'deploy' | 'rollback';
export interface JobRequest {
  v: 1; id: number; kind: JobKind; mode: 'simulate' | 'apply'; project: string;
  adaptationHash: string;
  plan: { hasTests: boolean; viteBase: boolean; outputDir: string };
  /** deploy: artefato verificado do build aprovado; rollback: artefato alvo (opcional = release anterior). */
  artifactHash: string | null;
  port: number;
}
export interface PhaseResult { name: string; argv: string[]; exitCode: number | null; durationMs: number; timedOut: boolean; logFile: string | null; logSha256: string | null; simulated: boolean }
export interface CheckResult { id: string; ok: boolean; detail: string }
export interface JobResult {
  v: 1; id: number; kind: JobKind; mode: 'simulate' | 'apply';
  state: 'succeeded' | 'failed';
  /** true somente se o EXECUTOR verificou as evidências (saídas, hashes, health check) — nunca por declaração. */
  verified: boolean;
  summary: string;
  phases: PhaseResult[]; checks: CheckResult[];
  artifact: { hash: string; files: number; totalBytes: number } | null;
  release: { artifactHash: string; url: string; previous: string | null; rolledBack: boolean } | null;
  evidenceSha256: string | null;
  runner: { version: string; podman: string | null; rootless: boolean | null };
  startedAt: string; finishedAt: string;
}
export interface Heartbeat { at: string; version: string; podman: string | null; rootless: boolean | null; pid: number }

export const spoolDirs = (dataDir: string) => {
  const r = path.join(dataDir, 'runner');
  return { root: r, jobs: path.join(r, 'jobs'), claimed: path.join(r, 'claimed'), results: path.join(r, 'results'), runs: path.join(r, 'runs'), artifacts: path.join(r, 'artifacts'), releases: path.join(r, 'releases'), heartbeat: path.join(r, 'heartbeat.json') };
};

const HASH = /^[a-f0-9]{64}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function validateJob(x: unknown): JobRequest {
  const bad = (m: string): never => { throw new Error(`Pedido de job inválido: ${m}`); };
  const j = x as Record<string, unknown>;
  if (!j || typeof j !== 'object' || j.v !== 1) bad('versão');
  if (!Number.isSafeInteger(j.id) || (j.id as number) <= 0) bad('id');
  if (!['build', 'deploy', 'rollback'].includes(j.kind as string)) bad('kind');
  if (!['simulate', 'apply'].includes(j.mode as string)) bad('mode');
  if (typeof j.project !== 'string' || !SLUG.test(j.project)) bad('project');
  if (typeof j.adaptationHash !== 'string' || !HASH.test(j.adaptationHash)) bad('adaptationHash');
  if (j.artifactHash !== null && (typeof j.artifactHash !== 'string' || !HASH.test(j.artifactHash))) bad('artifactHash');
  if (j.kind === 'deploy' && !j.artifactHash) bad('deploy exige artifactHash');
  if (!Number.isInteger(j.port) || (j.port as number) < 1024 || (j.port as number) > 65535) bad('port');
  const p = j.plan as Record<string, unknown> | undefined;
  if (!p || typeof p.hasTests !== 'boolean' || typeof p.viteBase !== 'boolean' || typeof p.outputDir !== 'string') bad('plan');
  safeRelative(p!.outputDir as string);
  const keys = Object.keys(j).sort().join(',');
  if (keys !== 'adaptationHash,artifactHash,id,kind,mode,plan,port,project,v') bad('campos inesperados');
  return j as unknown as JobRequest;
}

export async function writeAtomic(file: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o770 });
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o660, flag: 'wx' });
  await rename(tmp, file);
}

export async function enqueue(dataDir: string, job: JobRequest): Promise<void> {
  validateJob(job);
  await writeAtomic(path.join(spoolDirs(dataDir).jobs, `${job.id}.json`), job);
}

/** Assume o próximo job (rename atômico). Retorna null se a fila estiver vazia. Arquivos estranhos são ignorados. */
export async function claimNext(dataDir: string): Promise<{ job: JobRequest | null; error: string | null; id: number } | null> {
  const d = spoolDirs(dataDir);
  await mkdir(d.claimed, { recursive: true, mode: 0o770 });
  let names: string[] = [];
  try { names = (await readdir(d.jobs)).filter((n) => /^\d{1,15}\.json$/.test(n)).sort((a, b) => parseInt(a) - parseInt(b)); } catch { return null; }
  for (const n of names) {
    const dest = path.join(d.claimed, n);
    try { await rename(path.join(d.jobs, n), dest); } catch { continue; }
    const id = parseInt(n);
    try {
      const st = await lstat(dest);
      if (!st.isFile() || st.size > 64_000) throw new Error('arquivo de pedido inválido');
      const job = validateJob(JSON.parse(await readFile(dest, 'utf8')));
      if (job.id !== id) throw new Error('id diverge do nome do arquivo');
      return { job, error: null, id };
    } catch (e) { return { job: null, error: (e as Error).message, id }; }
  }
  return null;
}

/** Lado da API: lê um resultado e valida a forma (o conteúdo vem de outro processo). */
export async function readResult(dataDir: string, id: number): Promise<JobResult | null> {
  const f = path.join(spoolDirs(dataDir).results, `${id}.json`);
  let raw: string;
  try { const st = await lstat(f); if (!st.isFile() || st.size > 2_000_000) return null; raw = await readFile(f, 'utf8'); } catch { return null; }
  const r = JSON.parse(raw) as JobResult;
  if (r?.v !== 1 || r.id !== id || !['succeeded', 'failed'].includes(r.state) || typeof r.verified !== 'boolean' || !Array.isArray(r.phases) || !Array.isArray(r.checks)) throw new Error(`Resultado ${id} malformado.`);
  if (r.artifact && !HASH.test(r.artifact.hash)) throw new Error(`Resultado ${id}: hash de artefato inválido.`);
  // Coerência mínima: "verificado" exige todas as verificações aprovadas e, em build/implantação reais, nenhuma fase simulada.
  if (r.verified && (r.state !== 'succeeded' || r.checks.some((c) => !c.ok) || (r.mode === 'apply' && r.phases.some((p) => p.simulated)))) r.verified = false;
  return r;
}

export async function readHeartbeat(dataDir: string): Promise<Heartbeat | null> {
  try { const h = JSON.parse(await readFile(spoolDirs(dataDir).heartbeat, 'utf8')) as Heartbeat; return typeof h?.at === 'string' ? h : null; } catch { return null; }
}
