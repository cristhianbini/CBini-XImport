/**
 * Engenharia Evolutiva — rotas. Uma solicitação vira uma missão (kind = 'evolution') no motor existente.
 * Linha de vida: marcos (importado/adaptado/homologado/publicado/desenvolvimento) apontam para versões imutáveis.
 * "Publicado" registrado manualmente é uma DECLARAÇÃO do operador (source = operator) — o XImport ainda não implanta.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { appendAudit } from '../db/index.ts';
import { EVOLUTION_CATEGORIES, planEvolution, assessDivergence, type BaselineKind, type EvolutionCategory } from '../engine/evolution.ts';
import { ROLES } from '../engine/agents.ts';
import type { AgentRoleId } from '../engine/types.ts';
import { requireRole, type Principal } from './auth.ts';
import { compareSnapshots, currentSnapshotId } from './views.ts';
import { insertMission } from './engineering.ts';
import type { BaselineItem, EvolutionOverview, EvolutionRequestItem } from './contract.ts';

const KINDS = ['imported', 'adapted', 'homologated', 'published', 'development'] as const;
const ROLE_IDS = ROLES.map((r) => r.id) as [AgentRoleId, ...AgentRoleId[]];
const BaselineSchema = z.object({ snapshotId: z.number().int().positive(), kind: z.enum(KINDS), label: z.string().trim().max(120).optional(), notes: z.string().max(4000).optional() }).strict();
const RequestSchema = z.object({
  title: z.string().trim().min(1).max(160), description: z.string().trim().min(1).max(20000),
  category: z.enum(Object.keys(EVOLUTION_CATEGORIES) as [EvolutionCategory, ...EvolutionCategory[]]),
  priority: z.enum(['low', 'normal', 'high', 'critical']).default('normal'),
  baseBaselineId: z.number().int().positive(), mode: z.enum(['economico', 'inteligente', 'potencia', 'personalizado']),
  customGroups: z.array(z.array(z.enum(ROLE_IDS)).min(1)).max(8).optional(),
}).strict();
type Row = Record<string, unknown>;

export function registerEvolution(app: FastifyInstance, { db, actorOf }: { db: Db; actorOf: (p?: Principal) => string }): void {
  const project = (slug: string) => db.prepare('SELECT id, slug, name, archived_at FROM projects WHERE slug = ?').get(slug) as { id: number; slug: string; name: string; archived_at: string | null } | undefined;
  const baselines = (projectId: number): BaselineItem[] => (db.prepare(`SELECT b.*, s.content_hash, s.created_at AS snap_at FROM project_baselines b JOIN snapshots s ON s.id = b.snapshot_id WHERE b.project_id = ? ORDER BY b.id DESC`).all(projectId) as Row[])
    .map((b) => ({ id: Number(b.id), snapshotId: Number(b.snapshot_id), kind: b.kind as BaselineKind, label: (b.label as string) ?? null, notes: (b.notes as string) ?? null, source: b.source as BaselineItem['source'], recordedBy: String(b.recorded_by), recordedAt: String(b.recorded_at), contentHash: String(b.content_hash) }));
  const latestOf = (list: BaselineItem[], kind: BaselineKind) => list.find((b) => b.kind === kind) ?? null;
  const divergenceFor = (projectId: number, base: BaselineItem | null, list: BaselineItem[]) => {
    const pub = latestOf(list, 'published');
    const diff = base && pub && base.snapshotId !== pub.snapshotId ? compareSnapshots(db, projectId, pub.snapshotId, base.snapshotId)?.counts ?? null : null;
    return assessDivergence(base ? { kind: base.kind, snapshotId: base.snapshotId } : null, pub ? { snapshotId: pub.snapshotId } : null, diff);
  };
  const syncState = (r: Row): EvolutionRequestItem['state'] => {
    if (r.state === 'rejected' || r.state === 'cancelled') return r.state as EvolutionRequestItem['state'];
    const ms = r.mission_id ? (db.prepare('SELECT state FROM missions WHERE id = ?').get(r.mission_id as number) as { state: string } | undefined)?.state : undefined;
    return ms === 'completed' ? 'completed' : ms === 'cancelled' ? 'cancelled' : ms === 'active' || ms === 'paused' ? 'in_progress' : 'planned';
  };
  const requests = (projectId: number): EvolutionRequestItem[] => (db.prepare('SELECT * FROM evolution_requests WHERE project_id = ? ORDER BY id DESC').all(projectId) as Row[])
    .map((r) => ({ id: Number(r.id), title: String(r.title), description: String(r.description), category: r.category as EvolutionCategory, categoryLabel: EVOLUTION_CATEGORIES[r.category as EvolutionCategory] ?? String(r.category),
      priority: r.priority as EvolutionRequestItem['priority'], baseBaselineId: (r.base_baseline_id as number) ?? null, state: syncState(r), missionId: (r.mission_id as number) ?? null,
      divergence: JSON.parse(String(r.divergence_json)), createdBy: String(r.created_by), createdAt: String(r.created_at), updatedAt: String(r.updated_at) }));

  app.get<{ Params: { slug: string } }>('/api/projects/:slug/evolution', async (req, reply): Promise<EvolutionOverview | void> => {
    if (!requireRole(req.principal ?? null, 'viewer')) return reply.code(403).send({ code: 'FORBIDDEN' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const list = baselines(p.id);
    const versions = (db.prepare('SELECT id, content_hash, created_at, file_count FROM snapshots WHERE project_id = ? ORDER BY id DESC').all(p.id) as Row[])
      .map((s) => ({ id: Number(s.id), contentHash: String(s.content_hash), createdAt: String(s.created_at), fileCount: Number(s.file_count) }));
    const defaultBase = latestOf(list, 'published') ?? latestOf(list, 'homologated') ?? list[0] ?? null;
    return { categories: EVOLUTION_CATEGORIES, baselines: list, versions, currentSnapshotId: currentSnapshotId(db, p.id), defaultBaseId: defaultBase?.id ?? null,
      published: latestOf(list, 'published'), defaultDivergence: divergenceFor(p.id, defaultBase, list), requests: requests(p.id) };
  });

  app.post<{ Params: { slug: string } }>('/api/projects/:slug/baselines', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Seu papel não permite esta operação.' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const b = BaselineSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Dados do marco inválidos.' });
    if (!db.prepare('SELECT 1 FROM snapshots WHERE id = ? AND project_id = ?').get(b.data.snapshotId, p.id)) return reply.code(404).send({ code: 'SNAPSHOT_NOT_FOUND', message: 'Versão não pertence a este projeto.' });
    const id = Number(db.prepare("INSERT INTO project_baselines (project_id, snapshot_id, kind, label, notes, source, recorded_by) VALUES (?,?,?,?,?,'operator',?)")
      .run(p.id, b.data.snapshotId, b.data.kind, b.data.label ?? null, b.data.notes ?? null, actorOf(req.principal)).lastInsertRowid);
    appendAudit(db, { actor: actorOf(req.principal), action: 'project.baseline.recorded', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { baselineId: id, kind: b.data.kind, snapshotId: b.data.snapshotId } });
    return { ok: true, id };
  });

  app.get<{ Params: { slug: string }; Querystring: { from?: string; to?: string } }>('/api/projects/:slug/compare', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return reply.code(403).send({ code: 'FORBIDDEN' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const d = compareSnapshots(db, p.id, Number(req.query.from), Number(req.query.to));
    return d ?? reply.code(404).send({ code: 'SNAPSHOT_NOT_FOUND', message: 'As duas versões precisam pertencer a este projeto.' });
  });

  app.post<{ Params: { slug: string } }>('/api/projects/:slug/evolution', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Seu papel não permite esta operação.' });
    const p = project(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    if (p.archived_at) return reply.code(409).send({ code: 'PROJECT_ARCHIVED', message: 'Projeto na lixeira.' });
    const b = RequestSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Preencha título, descrição, categoria, versão-base e modalidade.' });
    if (b.data.mode === 'personalizado' && !b.data.customGroups?.length) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Defina as sessões do modo personalizado.' });
    const list = baselines(p.id);
    const base = list.find((x) => x.id === b.data.baseBaselineId);
    if (!base) return reply.code(404).send({ code: 'BASELINE_NOT_FOUND', message: 'Versão-base não pertence a este projeto.' });
    const divergence = divergenceFor(p.id, base, list);
    const draft = planEvolution({ title: b.data.title, category: b.data.category, priority: b.data.priority }, { mode: b.data.mode, baseKind: base.kind, divergence, sandboxAvailable: false, customGroups: b.data.customGroups });
    const actor = actorOf(req.principal);
    const reqId = Number(db.prepare('INSERT INTO evolution_requests (project_id, title, description, category, priority, base_baseline_id, divergence_json, created_by) VALUES (?,?,?,?,?,?,?,?)')
      .run(p.id, b.data.title, b.data.description, b.data.category, b.data.priority, base.id, JSON.stringify(divergence), actor).lastInsertRowid);
    const missionId = insertMission(db, { projectId: p.id, snapshotId: base.snapshotId, title: `Evolução: ${b.data.title}`, mode: b.data.mode, draft, budget: {}, actor, kind: 'evolution', requestId: reqId });
    db.prepare("UPDATE evolution_requests SET mission_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(missionId, reqId);
    appendAudit(db, { actor, action: 'evolution.requested', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { requestId: reqId, missionId, category: b.data.category, base: base.kind, divergence: divergence.status } });
    return reply.code(201).send({ requestId: reqId, missionId, divergence });
  });

  app.post<{ Params: { id: string } }>('/api/evolution/:id/action', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Seu papel não permite esta operação.' });
    const b = z.object({ action: z.enum(['cancel', 'reject']), reason: z.string().max(2000).optional() }).strict().safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST' });
    const r = db.prepare('SELECT * FROM evolution_requests WHERE id = ?').get(Number(req.params.id)) as Row | undefined;
    if (!r) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Solicitação não encontrada.' });
    if (['completed', 'rejected', 'cancelled'].includes(syncState(r))) return reply.code(409).send({ code: 'INVALID_TRANSITION', message: 'Solicitação já encerrada.' });
    const actor = actorOf(req.principal);
    db.prepare("UPDATE evolution_requests SET state = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(b.data.action === 'cancel' ? 'cancelled' : 'rejected', r.id as number);
    if (r.mission_id) {
      db.prepare("UPDATE mission_tasks SET state = 'cancelled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE mission_id = ? AND state NOT IN ('done','skipped','cancelled','failed')").run(r.mission_id as number);
      db.prepare("UPDATE missions SET state = 'cancelled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(r.mission_id as number);
      db.prepare('INSERT INTO mission_events (mission_id, actor, type, detail) VALUES (?,?,?,?)').run(r.mission_id as number, actor, `evolution.${b.data.action}`, JSON.stringify({ reason: b.data.reason ?? null }));
    }
    appendAudit(db, { actor, action: `evolution.${b.data.action}`, targetType: 'evolution', targetId: Number(r.id), outcome: 'ok' });
    return { ok: true };
  });
}
