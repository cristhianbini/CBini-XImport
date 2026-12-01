/**
 * Adaptação → build isolado → testes → implantação controlada (Missão 007, D39–D41).
 * A API NUNCA executa: cria versões adaptadas (transformação de arquivos), registra pedidos e decisões e os entrega
 * ao executor separado por uma fila em diretório. Execução REAL (mode=apply) só entra na fila após aprovação de um
 * administrador. "Verificado" vem do executor e é revalidado aqui (readResult) — nunca de uma declaração da IA.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { readFile, unlink, access } from 'node:fs/promises';
import path from 'node:path';
import type { Db } from '../db/index.ts';
import { appendAudit } from '../db/index.ts';
import { verifySnapshot, redactSecrets } from '../safe/index.ts';
import { scanProject, scanDirectory, type ScanResult } from '../scan/index.ts';
import { assessReadiness, type Readiness } from '../adapt/readiness.ts';
import { createAdaptedVersion } from '../adapt/create.ts';
import { lineDiff } from '../adapt/diff.ts';
import { enqueue, readResult, readHeartbeat, spoolDirs, type JobRequest, type JobResult } from '../sandbox/spool.ts';
import { requireRole, type Principal } from './auth.ts';
import { currentSnapshotId } from './views.ts';
import type { AdaptationDiff, AdaptationItem, AdaptationOverview, RunnerStatus, SandboxJobItem } from './contract.ts';

type Row = Record<string, unknown>;
const CreateSchema = z.object({ publicEnv: z.record(z.string().regex(/^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_)[A-Z0-9_]{1,80}$/), z.string().max(2000)).default({}) }).strict();
const JobSchema = z.object({ adaptationId: z.number().int().positive(), kind: z.enum(['build', 'deploy', 'rollback']), mode: z.enum(['simulate', 'apply']), buildJobId: z.number().int().positive().optional() }).strict();
const DecisionSchema = z.object({ approve: z.boolean(), note: z.string().max(500).optional() }).strict();
const HEARTBEAT_STALE_MS = 30_000;

export const portFor = (projectId: number) => 18000 + (projectId % 2000);

export function registerAdaptation(app: FastifyInstance, { db, actorOf, dataDir }: { db: Db; actorOf: (p?: Principal) => string; dataDir: string }): void {
  const project = (slug: string) => db.prepare('SELECT id, slug, name FROM projects WHERE slug = ?').get(slug) as { id: number; slug: string; name: string } | undefined;
  const readinessCache = new Map<number, { scan: ScanResult; readiness: Readiness }>();

  /** Análise estática (offline) da versão + achados críticos já registrados no banco (ex.: .env que não entra no snapshot). */
  const analyze = async (snapshotId: number, snapPath: string) => {
    const hit = readinessCache.get(snapshotId);
    if (hit) return hit;
    await verifySnapshot(snapPath);
    const tree = path.join(snapPath, 'tree');
    const scan = await scanProject(await scanDirectory(tree));
    const dbCritical = db.prepare("SELECT code, detector, severity, category, title, file, line FROM findings WHERE snapshot_id = ? AND category = 'secret' AND severity = 'critical'").all(snapshotId) as Row[];
    if (dbCritical.length && !scan.findings.some((f) => f.category === 'secret' && f.severity === 'critical')) scan.findings.push(...dbCritical.map((f) => ({ ...f }) as unknown as ScanResult['findings'][number]));
    const read = async (n: string) => { try { return await readFile(path.join(tree, n), 'utf8'); } catch { return null; } };
    const vite = (await Promise.all(['vite.config.ts', 'vite.config.js', 'vite.config.mts', 'vite.config.mjs'].map(read))).find((x) => x !== null) ?? null;
    const out = { scan, readiness: assessReadiness(scan, { packageJson: await read('package.json'), viteConfig: vite }) };
    readinessCache.set(snapshotId, out);
    return out;
  };

  const adaptations = (projectId: number): AdaptationItem[] => (db.prepare('SELECT * FROM adaptations WHERE project_id = ? ORDER BY id DESC').all(projectId) as Row[]).map((a) => ({
    id: Number(a.id), snapshotId: Number(a.snapshot_id), contentHash: String(a.content_hash), stack: String(a.stack), changes: JSON.parse(String(a.changes_json)),
    envNames: JSON.parse(String(a.env_names_json)), createdBy: String(a.created_by), createdAt: String(a.created_at) }));

  /** Sincroniza o estado dos jobs com a fila (resultado do executor; "running" quando já assumido). */
  const sync = async (projectId: number) => {
    const d = spoolDirs(dataDir);
    for (const j of db.prepare("SELECT id, kind FROM sandbox_jobs WHERE project_id = ? AND state IN ('queued','running')").all(projectId) as { id: number; kind: string }[]) {
      let r: JobResult | null = null;
      try { r = await readResult(dataDir, j.id); } catch (e) {
        db.prepare("UPDATE sandbox_jobs SET state = 'failed', verified = 0, result_json = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
          .run(JSON.stringify({ summary: (e as Error).message }), j.id);
        continue;
      }
      if (r) {
        if (r.kind !== j.kind && r.checks.every((c) => c.id !== 'runner')) r = { ...r, state: 'failed', verified: false, summary: 'Resultado não corresponde ao pedido.' };
        db.prepare("UPDATE sandbox_jobs SET state = ?, verified = ?, result_json = ?, finished_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
          .run(r.state, r.verified ? 1 : 0, JSON.stringify(r), r.finishedAt || new Date().toISOString(), j.id);
        appendAudit(db, { actor: 'runner', action: `sandbox.${j.kind}.${r.state}`, targetType: 'project', targetId: projectId, outcome: r.state === 'succeeded' ? 'ok' : 'error', detail: { jobId: j.id, verified: r.verified, evidenceSha256: r.evidenceSha256 } });
        if (r.state === 'succeeded' && r.verified && r.mode === 'apply' && j.kind !== 'build') {
          const sid = (db.prepare('SELECT a.snapshot_id FROM sandbox_jobs s JOIN adaptations a ON a.id = s.adaptation_id WHERE s.id = ?').get(j.id) as { snapshot_id: number }).snapshot_id;
          db.prepare("INSERT INTO project_baselines (project_id, snapshot_id, kind, label, notes, source, recorded_by) VALUES (?,?,'homologated',?,?,'deploy','runner')")
            .run(projectId, sid, `homologação: job #${j.id}`, `Artefato ${r.release?.artifactHash ?? '?'} servido em ${r.release?.url ?? '?'} (health check verificado pelo executor).`);
        }
      } else {
        try { await access(path.join(d.claimed, `${j.id}.json`)); db.prepare("UPDATE sandbox_jobs SET state = 'running', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND state = 'queued'").run(j.id); } catch { /* ainda na fila */ }
      }
    }
  };

  const jobs = (projectId: number): SandboxJobItem[] => (db.prepare('SELECT * FROM sandbox_jobs WHERE project_id = ? ORDER BY id DESC LIMIT 100').all(projectId) as Row[]).map((j) => ({
    id: Number(j.id), adaptationId: Number(j.adaptation_id), kind: j.kind as SandboxJobItem['kind'], mode: j.mode as SandboxJobItem['mode'], buildJobId: (j.build_job_id as number) ?? null,
    state: j.state as SandboxJobItem['state'], verified: j.verified === 1, requestedBy: String(j.requested_by), decidedBy: (j.decided_by as string) ?? null, decidedAt: (j.decided_at as string) ?? null,
    createdAt: String(j.created_at), finishedAt: (j.finished_at as string) ?? null, result: j.result_json ? JSON.parse(String(j.result_json)) : null }));

  const runnerStatus = async (): Promise<RunnerStatus> => {
    const h = await readHeartbeat(dataDir);
    const fresh = !!h && Date.now() - Date.parse(h.at) < HEARTBEAT_STALE_MS;
    return { connected: fresh, lastSeen: h?.at ?? null, version: h?.version ?? null, podman: h?.podman ?? null, rootless: h?.rootless ?? null,
      reason: !h ? 'Nenhum executor conectado nesta instalação (o executor roda no host da VM de homologação: node scripts/runner.ts watch).' : !fresh ? 'Executor sem batimento recente.' : h.rootless !== true ? 'Executor conectado sem Podman rootless: só simulações.' : null };
  };

  const release = (projectId: number) => {
    const r = db.prepare("SELECT id, result_json, finished_at FROM sandbox_jobs WHERE project_id = ? AND kind IN ('deploy','rollback') AND mode = 'apply' AND state = 'succeeded' AND verified = 1 ORDER BY id DESC LIMIT 1").get(projectId) as Row | undefined;
    if (!r) return null;
    const res = JSON.parse(String(r.result_json)) as JobResult;
    return res.release ? { artifactHash: res.release.artifactHash, url: res.release.url, jobId: Number(r.id), at: String(r.finished_at) } : null;
  };

  app.get<{ Params: { slug: string } }>('/api/projects/:slug/adaptation', async (req, reply): Promise<AdaptationOverview | void> => {
    if (!requireRole(req.principal ?? null, 'viewer')) return reply.code(403).send({ code: 'FORBIDDEN' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const sid = currentSnapshotId(db, p.id);
    const snap = sid ? db.prepare('SELECT id, path FROM snapshots WHERE id = ? AND project_id = ?').get(sid, p.id) as { id: number; path: string } | undefined : undefined;
    await sync(p.id);
    return { snapshotId: snap?.id ?? null, readiness: snap ? (await analyze(snap.id, snap.path)).readiness : null, adaptations: adaptations(p.id), jobs: jobs(p.id), runner: await runnerStatus(), port: portFor(p.id), release: release(p.id) };
  });

  app.post<{ Params: { slug: string } }>('/api/projects/:slug/adaptations', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Seu papel não permite esta operação.' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const b = CreateSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Variáveis públicas inválidas (somente VITE_/NEXT_PUBLIC_/REACT_APP_/PUBLIC_).' });
    const sid = currentSnapshotId(db, p.id);
    const snap = sid ? db.prepare('SELECT id, path, content_hash FROM snapshots WHERE id = ? AND project_id = ?').get(sid, p.id) as { id: number; path: string; content_hash: string } | undefined : undefined;
    if (!snap) return reply.code(409).send({ code: 'NO_SNAPSHOT', message: 'Projeto sem versão importada.' });
    const { scan, readiness } = await analyze(snap.id, snap.path);
    const unknown = Object.keys(b.data.publicEnv).filter((k) => !readiness.publicEnv.includes(k));
    if (unknown.length) return reply.code(400).send({ code: 'UNKNOWN_ENV', message: `Variáveis não detectadas no projeto: ${unknown.join(', ')}.` });
    const actor = actorOf(req.principal);
    const out = await createAdaptedVersion({ snapshotDir: snap.path, adaptedRoot: path.join(dataDir, 'adapted'), tmpRoot: path.join(dataDir, 'tmp'), scan, publicEnv: b.data.publicEnv, sourceLabel: `${p.name} · versão #${snap.id} (${snap.content_hash.slice(0, 12)})` });
    if (!out.ok) {
      appendAudit(db, { actor, action: 'adaptation.blocked', targetType: 'project', targetId: p.id, outcome: 'denied', detail: { snapshotId: snap.id, blocks: out.readiness.checks.filter((c) => c.status === 'block').map((c) => c.id) } });
      return reply.code(409).send({ code: 'NOT_SUPPORTED', message: 'Projeto fora da stack de referência desta versão.', readiness: out.readiness });
    }
    const existing = db.prepare('SELECT id FROM adaptations WHERE project_id = ? AND content_hash = ?').get(p.id, out.hash) as { id: number } | undefined;
    if (existing) return { ok: true, id: existing.id, hash: out.hash, reused: true };
    const id = Number(db.prepare('INSERT INTO adaptations (project_id, snapshot_id, content_hash, stack, readiness_json, changes_json, env_names_json, created_by) VALUES (?,?,?,?,?,?,?,?)')
      .run(p.id, snap.id, out.hash, out.readiness.stack, JSON.stringify(out.readiness), JSON.stringify(out.changes), JSON.stringify(Object.keys(b.data.publicEnv).sort()), actor).lastInsertRowid);
    db.prepare("INSERT INTO project_baselines (project_id, snapshot_id, kind, label, notes, source, recorded_by) VALUES (?,?,'adapted',?,?,'operator',?)")
      .run(p.id, snap.id, `adaptação #${id}`, `Versão adaptada ${out.hash.slice(0, 12)} (${out.changes.length} alteração(ões)).`, actor);
    appendAudit(db, { actor, action: 'adaptation.created', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { adaptationId: id, snapshotId: snap.id, hash: out.hash, changes: out.changes.map((c) => c.file) } });
    return { ok: true, id, hash: out.hash, reused: false };
  });

  app.get<{ Params: { slug: string; id: string } }>('/api/projects/:slug/adaptations/:id/diff', async (req, reply): Promise<AdaptationDiff | void> => {
    if (!requireRole(req.principal ?? null, 'viewer')) return reply.code(403).send({ code: 'FORBIDDEN' });
    const p = project(req.params.slug);
    const a = p ? db.prepare('SELECT a.*, s.path AS snap_path FROM adaptations a JOIN snapshots s ON s.id = a.snapshot_id WHERE a.id = ? AND a.project_id = ?').get(Number(req.params.id), p.id) as Row | undefined : undefined;
    if (!a) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Adaptação não encontrada.' });
    const adaptedTree = path.join(dataDir, 'adapted', String(a.content_hash), 'tree');
    const read = async (root: string, f: string) => { try { return await readFile(path.join(root, f), 'utf8'); } catch { return ''; } };
    const files = [];
    for (const c of JSON.parse(String(a.changes_json)) as { file: string; action: string; reason: string }[]) {
      if (!/^[\w.-]+(\/[\w.-]+)*$/.test(c.file) || c.file.split('/').includes('..')) continue;
      const before = c.action === 'added' ? '' : await read(path.join(String(a.snap_path), 'tree'), c.file);
      const after = c.action === 'removed' ? '' : await read(adaptedTree, c.file);
      files.push({ ...c, ...lineDiff(before, after) });
    }
    return { adaptationId: Number(a.id), files };
  });

  app.post<{ Params: { slug: string } }>('/api/projects/:slug/jobs', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Seu papel não permite esta operação.' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const b = JobSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Pedido inválido.' });
    const a = db.prepare('SELECT id FROM adaptations WHERE id = ? AND project_id = ?').get(b.data.adaptationId, p.id);
    if (!a) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Adaptação não pertence a este projeto.' });
    if (b.data.kind === 'deploy') {
      await sync(p.id);
      const bj = b.data.buildJobId ? db.prepare("SELECT 1 FROM sandbox_jobs WHERE id = ? AND project_id = ? AND adaptation_id = ? AND kind = 'build' AND mode = 'apply' AND state = 'succeeded' AND verified = 1").get(b.data.buildJobId, p.id, b.data.adaptationId) : undefined;
      if (!bj) return reply.code(409).send({ code: 'BUILD_NOT_VERIFIED', message: 'A implantação exige um build REAL desta adaptação, concluído e verificado pelo executor.' });
    }
    const actor = actorOf(req.principal);
    const state = b.data.mode === 'simulate' ? 'queued' : 'awaiting_approval';
    const id = Number(db.prepare('INSERT INTO sandbox_jobs (project_id, adaptation_id, kind, mode, build_job_id, state, requested_by) VALUES (?,?,?,?,?,?,?)')
      .run(p.id, b.data.adaptationId, b.data.kind, b.data.mode, b.data.buildJobId ?? null, state, actor).lastInsertRowid);
    if (state === 'queued') await enqueue(dataDir, requestFor(id));
    appendAudit(db, { actor, action: `sandbox.${b.data.kind}.requested`, targetType: 'project', targetId: p.id, outcome: 'ok', detail: { jobId: id, mode: b.data.mode, state } });
    return { ok: true, id, state };
  });

  /** Monta o pedido para o executor a partir do BANCO (nunca do corpo da requisição). */
  const requestFor = (jobId: number): JobRequest => {
    const j = db.prepare('SELECT s.*, a.content_hash, a.readiness_json, p.slug FROM sandbox_jobs s JOIN adaptations a ON a.id = s.adaptation_id JOIN projects p ON p.id = s.project_id WHERE s.id = ?').get(jobId) as Row;
    const rd = JSON.parse(String(j.readiness_json)) as Readiness;
    let artifactHash: string | null = null;
    if (j.kind === 'deploy') artifactHash = (JSON.parse(String((db.prepare('SELECT result_json FROM sandbox_jobs WHERE id = ?').get(j.build_job_id as number) as Row).result_json)) as JobResult).artifact!.hash;
    return { v: 1, id: jobId, kind: j.kind as JobRequest['kind'], mode: j.mode as JobRequest['mode'], project: String(j.slug), adaptationHash: String(j.content_hash),
      plan: { hasTests: !!rd.plan?.test, viteBase: !!rd.plan?.build.includes('--base=./'), outputDir: rd.plan?.outputDir ?? 'dist' }, artifactHash, port: portFor(Number(j.project_id)) };
  };

  app.post<{ Params: { slug: string; id: string } }>('/api/projects/:slug/jobs/:id/decision', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'admin')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Somente administradores aprovam execuções reais.' });
    const p = project(req.params.slug);
    const b = DecisionSchema.safeParse(req.body ?? {});
    if (!p || !b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Pedido inválido.' });
    const id = Number(req.params.id);
    const actor = actorOf(req.principal);
    const r = db.prepare("UPDATE sandbox_jobs SET state = ?, decided_by = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND project_id = ? AND state = 'awaiting_approval'")
      .run(b.data.approve ? 'queued' : 'rejected', actor, id, p.id);
    if (r.changes !== 1) return reply.code(409).send({ code: 'NOT_PENDING', message: 'Job não está aguardando aprovação.' });
    if (b.data.approve) await enqueue(dataDir, requestFor(id));
    appendAudit(db, { actor, action: b.data.approve ? 'sandbox.job.approved' : 'sandbox.job.rejected', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { jobId: id, note: b.data.note ?? null } });
    return { ok: true, state: b.data.approve ? 'queued' : 'rejected' };
  });

  app.post<{ Params: { slug: string; id: string } }>('/api/projects/:slug/jobs/:id/cancel', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Seu papel não permite esta operação.' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const id = Number(req.params.id);
    const j = db.prepare('SELECT state FROM sandbox_jobs WHERE id = ? AND project_id = ?').get(id, p.id) as { state: string } | undefined;
    if (!j || !['awaiting_approval', 'queued'].includes(j.state)) return reply.code(409).send({ code: 'NOT_CANCELLABLE', message: 'Só é possível cancelar jobs ainda não assumidos pelo executor.' });
    if (j.state === 'queued') {
      // Retirar da fila é atômico: se o executor já assumiu (arquivo saiu de jobs/), o cancelamento é recusado.
      try { await unlink(path.join(spoolDirs(dataDir).jobs, `${id}.json`)); } catch { return reply.code(409).send({ code: 'ALREADY_CLAIMED', message: 'O executor já assumiu este job.' }); }
    }
    db.prepare("UPDATE sandbox_jobs SET state = 'cancelled', finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(id);
    appendAudit(db, { actor: actorOf(req.principal), action: 'sandbox.job.cancelled', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { jobId: id } });
    return { ok: true };
  });

  app.get<{ Params: { slug: string; id: string; phase: string } }>('/api/projects/:slug/jobs/:id/logs/:phase', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return reply.code(403).send({ code: 'FORBIDDEN' });
    const p = project(req.params.slug);
    const j = p ? db.prepare('SELECT result_json FROM sandbox_jobs WHERE id = ? AND project_id = ?').get(Number(req.params.id), p.id) as Row | undefined : undefined;
    const res = j?.result_json ? JSON.parse(String(j.result_json)) as JobResult : null;
    const ph = res?.phases.find((x) => x.name === req.params.phase);
    if (!ph?.logFile || !/^\d+\/logs\/[\w .-]+\.log$/.test(ph.logFile) || !ph.logFile.startsWith(`${req.params.id}/`)) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Log não encontrado.' });
    const text = await readFile(path.join(spoolDirs(dataDir).runs, ph.logFile), 'utf8').catch(() => null);
    if (text === null) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Log não encontrado.' });
    return reply.type('text/plain; charset=utf-8').send(redactSecrets(text.slice(-500_000)));
  });
}
