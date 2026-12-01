/**
 * Modelo de leitura da API. TODA consulta por dados de análise filtra por snapshot_id de um projeto específico.
 * Regressão evitada (0.2.x): uma subconsulta referenciava `plan_id` em `diagnostics` (coluna inexistente); o SQLite
 * resolvia o nome para a tabela externa e devolvia os passos de TODOS os projetos. Aqui o vínculo é sempre explícito:
 * plan_steps → plans.diagnostic_id → diagnostics.id → diagnostics.snapshot_id.
 */
import type { Db } from '../db/index.ts';
import { findDuplicates, deletionImpact } from '../db/repo.ts';
import { RULES_VERSION } from '../scan/index.ts';
import type { ScanResult, Finding, EnvRef, PlanStep, Capability } from '../scan/types.ts';
import type {
  AuditEventItem, DependencyRow, DiagnosticView, ImportItem, OverviewData, ProjectDetail, ProjectListItem, SeverityCounts, SnapshotAnalysis, StorageInfo, VersionItem,
} from './contract.ts';

type Row = Record<string, unknown>;
const zero = (): SeverityCounts => ({ critical: 0, high: 0, medium: 0, low: 0, info: 0 });
const parse = <T>(s: unknown, d: T): T => { try { return s == null ? d : JSON.parse(String(s)) as T; } catch { return d; } };

/** Snapshot vigente do projeto (coluna explícita; fallback para o mais recente em dados legados). */
export function currentSnapshotId(db: Db, projectId: number): number | null {
  const r = db.prepare('SELECT COALESCE(p.current_snapshot_id, (SELECT MAX(id) FROM snapshots s WHERE s.project_id = p.id)) AS sid FROM projects p WHERE p.id = ?').get(projectId) as { sid: number | null } | undefined;
  return r?.sid ?? null;
}

export function listProjects(db: Db, limit = 100, archived = false): ProjectListItem[] {
  const rows = db.prepare(`
    SELECT p.id, p.slug, p.name, p.source_type, p.source_ref, p.state, p.created_at, p.updated_at, p.archived_at,
      COALESCE(p.current_snapshot_id, (SELECT MAX(id) FROM snapshots s WHERE s.project_id = p.id)) AS sid,
      (SELECT COUNT(*) FROM snapshots s WHERE s.project_id = p.id) AS versions
    FROM projects p WHERE ${archived ? 'p.archived_at IS NOT NULL' : 'p.archived_at IS NULL'} ORDER BY p.id DESC LIMIT ?`).all(limit) as Row[];
  const diagQ = db.prepare('SELECT overall, rules_version, summary_json FROM diagnostics WHERE snapshot_id = ? ORDER BY id DESC LIMIT 1');
  const sevQ = db.prepare('SELECT severity, COUNT(*) AS n FROM findings WHERE snapshot_id = ? GROUP BY severity');
  const snapQ = db.prepare('SELECT content_hash, total_bytes, file_count FROM snapshots WHERE id = ?');
  const sameQ = db.prepare('SELECT COUNT(DISTINCT project_id) AS n FROM snapshots WHERE content_hash = ? AND project_id <> ?');
  return rows.map((r) => {
    const sid = r.sid as number | null;
    const d = sid ? diagQ.get(sid) as Row | undefined : undefined;
    const s = sid ? snapQ.get(sid) as Row | undefined : undefined;
    const findings = zero();
    if (sid) for (const x of sevQ.all(sid) as { severity: keyof SeverityCounts; n: number }[]) findings[x.severity] = x.n;
    return {
      id: Number(r.id), slug: String(r.slug), name: String(r.name), sourceType: r.source_type as 'github' | 'zip', sourceRef: (r.source_ref as string) ?? null,
      state: String(r.state), createdAt: String(r.created_at), updatedAt: String(r.updated_at), versions: Number(r.versions), currentSnapshotId: sid,
      overall: (d?.overall as ProjectListItem['overall']) ?? null, rulesVersion: (d?.rules_version as string) ?? null,
      files: Number(s?.file_count ?? 0), bytes: Number(s?.total_bytes ?? 0), findings,
      sameContentAs: s ? (sameQ.get(String(s.content_hash), Number(r.id)) as { n: number }).n : 0,
      archivedAt: (r.archived_at as string) ?? null,
    };
  });
}

function versionsOf(db: Db, projectId: number, current: number | null): VersionItem[] {
  const rows = db.prepare(`SELECT s.id, s.content_hash, s.total_bytes, s.file_count, s.created_at, s.import_id,
      (SELECT COUNT(DISTINCT o.project_id) FROM snapshots o WHERE o.content_hash = s.content_hash AND o.project_id <> s.project_id) AS shared
    FROM snapshots s WHERE s.project_id = ? ORDER BY s.id DESC`).all(projectId) as Row[];
  return rows.map((s) => ({ id: Number(s.id), contentHash: String(s.content_hash), totalBytes: Number(s.total_bytes), fileCount: Number(s.file_count), createdAt: String(s.created_at), importId: Number(s.import_id), current: Number(s.id) === current, sharedWith: Number(s.shared) }));
}

/** Análise completa de UM snapshot. `projectId` é exigido para impedir leitura de snapshot de outro projeto. */
export function loadAnalysis(db: Db, projectId: number, snapshotId: number): SnapshotAnalysis | null {
  const current = currentSnapshotId(db, projectId);
  const snapshot = versionsOf(db, projectId, current).find((v) => v.id === snapshotId);
  if (!snapshot) return null;

  const dependencies: DependencyRow[] = (db.prepare('SELECT name, version, section, file, is_supabase, is_lovable FROM dependencies WHERE snapshot_id = ? ORDER BY name, section, file').all(snapshotId) as Row[])
    .map((d) => ({ name: String(d.name), version: String(d.version), section: String(d.section), file: String(d.file), supabase: !!d.is_supabase, lovable: !!d.is_lovable }));
  const findings: Finding[] = (db.prepare(`SELECT code, detector, severity, category, title, file, line, detail, recommendation, credential_class FROM findings WHERE snapshot_id = ?
      ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, code, file, line`).all(snapshotId) as Row[])
    .map((f) => ({
      code: String(f.code), detector: String(f.detector), severity: f.severity as Finding['severity'], category: String(f.category), title: String(f.title),
      ...(f.file != null ? { file: String(f.file) } : {}), ...(f.line != null ? { line: Number(f.line) } : {}),
      ...(f.detail != null ? { detail: String(f.detail) } : {}), ...(f.recommendation != null ? { recommendation: String(f.recommendation) } : {}),
      ...(f.credential_class != null ? { credentialClass: f.credential_class as Finding['credentialClass'] } : {}),
    }));
  const env: EnvRef[] = (db.prepare('SELECT * FROM env_refs WHERE snapshot_id = ? ORDER BY name').all(snapshotId) as Row[]).map((e) => ({
    name: String(e.name), sources: parse(e.sources, []), locations: parse(e.locations, []), definedInDotenv: !!e.defined_in_dotenv, dotenvHasValue: !!e.dotenv_has_value,
    clientExposed: !!e.client_exposed, supabaseRelated: !!e.supabase_related,
    classification: (e.classification as EnvRef['classification']) ?? (e.client_exposed ? 'public_client' : 'server_config'), exampleOnly: !!e.example_only,
  }));

  const d = db.prepare('SELECT id, rules_version, overall, stack_json, supabase_json, summary_json FROM diagnostics WHERE snapshot_id = ? ORDER BY id DESC LIMIT 1').get(snapshotId) as Row | undefined;
  let diagnostic: DiagnosticView | null = null;
  let plan: PlanStep[] = [];
  if (d) {
    const summary = parse<Row>(d.summary_json, {});
    diagnostic = {
      rulesVersion: String(d.rules_version), overall: d.overall as DiagnosticView['overall'],
      capabilities: (summary.capabilities as Capability[]) ?? [], limitations: (summary.limitations as string[]) ?? [],
      stats: (summary.stats as DiagnosticView['stats']) ?? { files: snapshot.fileCount, bytes: snapshot.totalBytes, byCategory: {} },
      stack: parse(d.stack_json, {} as DiagnosticView['stack']), supabase: parse(d.supabase_json, {} as DiagnosticView['supabase']),
      deps: (summary.deps as DiagnosticView['deps']) ?? { packageManager: null, lockfiles: [], installScripts: [], lockInstallScriptPackages: 0, nonRegistryDeps: [] },
      architecture: (summary.architecture as DiagnosticView['architecture']) ?? null, technologies: (summary.technologies as DiagnosticView['technologies']) ?? null,
      planNotes: (summary.planNotes as string[]) ?? [],
      stale: String(d.rules_version) !== RULES_VERSION,
    };
    plan = (db.prepare(`SELECT ps.step_key, ps.phase, ps.phase_title, ps.title, ps.description, ps.capability, ps.effort, ps.requires_approval
        FROM plan_steps ps JOIN plans pl ON pl.id = ps.plan_id WHERE pl.diagnostic_id = ? ORDER BY ps.phase, ps.step_key`).all(Number(d.id)) as Row[])
      .map((s) => ({ id: String(s.step_key), phase: Number(s.phase), phaseTitle: String(s.phase_title), title: String(s.title), description: String(s.description), capability: (s.capability as string) ?? null, effort: s.effort as PlanStep['effort'], requiresApproval: !!s.requires_approval }));
  }
  return { snapshot, dependencies, findings, env, plan, diagnostic };
}

/** Reconstrói um ScanResult a partir das MESMAS linhas do JSON — o relatório Markdown nunca diverge da tela. */
export function toScanResult(a: SnapshotAnalysis): ScanResult | null {
  const d = a.diagnostic;
  if (!d) return null;
  return {
    schemaVersion: 1, rulesVersion: d.rulesVersion, inventory: [], stats: d.stats, stack: d.stack,
    architecture: d.architecture ?? undefined, technologies: d.technologies ?? undefined,
    deps: { ...d.deps, packages: a.dependencies.map((p) => ({ file: p.file, name: p.name, version: p.version, section: p.section as ScanResult['deps']['packages'][number]['section'], supabase: p.supabase, lovable: p.lovable })) },
    supabase: d.supabase, env: a.env, findings: a.findings,
    diagnostic: { rulesVersion: d.rulesVersion, overall: d.overall, capabilities: d.capabilities, limitations: d.limitations },
    plan: a.plan, planNotes: d.planNotes, skippedSensitive: [],
  };
}

const IMPORT_SELECT = `SELECT i.*, p.slug AS project_slug, p.name AS project_name FROM imports i LEFT JOIN projects p ON p.id = i.project_id`;

function toImport(db: Db, r: Row, withSteps: boolean): ImportItem {
  const started = Date.parse(String(r.started_at));
  const finished = r.finished_at ? Date.parse(String(r.finished_at)) : null;
  return {
    id: Number(r.id), kind: r.kind as ImportItem['kind'], ref: (r.ref as string) ?? null, name: (r.name as string) ?? null, mode: (r.mode as ImportItem['mode']) ?? 'new',
    state: r.state as ImportItem['state'], outcome: (r.outcome as ImportItem['outcome']) ?? null, failureCode: (r.failure_code as string) ?? null, failureMessage: (r.failure_message as string) ?? null,
    projectId: (r.project_id as number) ?? null, projectSlug: (r.project_slug as string) ?? null, projectName: (r.project_name as string) ?? null,
    startedAt: String(r.started_at), finishedAt: (r.finished_at as string) ?? null, durationMs: (r.duration_ms as number) ?? null,
    elapsedMs: Math.max(0, (finished ?? Date.now()) - started), bytes: (r.bytes as number) ?? null, fileCount: (r.file_count as number) ?? null,
    commitSha: (r.commit_sha as string) ?? null, contentHash: (r.content_hash as string) ?? null,
    steps: withSteps ? (db.prepare('SELECT state, at FROM import_steps WHERE import_id = ? ORDER BY id').all(Number(r.id)) as { state: string; at: string }[]) : [],
  };
}

export function getImport(db: Db, id: number): ImportItem | null {
  const r = db.prepare(`${IMPORT_SELECT} WHERE i.id = ?`).get(id) as Row | undefined;
  return r ? toImport(db, r, true) : null;
}

export function listImports(db: Db, opts: { limit?: number; projectId?: number } = {}): ImportItem[] {
  const limit = Math.min(200, Math.max(1, opts.limit ?? 30));
  const rows = (opts.projectId
    ? db.prepare(`${IMPORT_SELECT} WHERE i.project_id = ? OR i.target_project_id = ? ORDER BY i.id DESC LIMIT ?`).all(opts.projectId, opts.projectId, limit)
    : db.prepare(`${IMPORT_SELECT} ORDER BY i.id DESC LIMIT ?`).all(limit)) as Row[];
  return rows.map((r) => toImport(db, r, true));
}

export function projectDetail(db: Db, slug: string, snapshotId?: number): ProjectDetail | null {
  const p = db.prepare('SELECT * FROM projects WHERE slug = ?').get(slug) as Row | undefined;
  if (!p) return null;
  const id = Number(p.id);
  const cur = currentSnapshotId(db, id);
  const versions = versionsOf(db, id, cur);
  const wanted = snapshotId ?? cur;
  const current = wanted ? loadAnalysis(db, id, wanted) : null;
  const related = current ? findDuplicates(db, { sourceKey: (p.source_key as string) ?? undefined, contentHash: current.snapshot.contentHash }).filter((x) => x.projectId !== id) : [];
  return {
    project: { id, slug: String(p.slug), name: String(p.name), sourceType: p.source_type as 'github' | 'zip', sourceRef: (p.source_ref as string) ?? null, state: String(p.state), createdAt: String(p.created_at), updatedAt: String(p.updated_at), targetModality: (p.target_modality as string) ?? null, archivedAt: (p.archived_at as string) ?? null },
    versions, current, imports: listImports(db, { projectId: id, limit: 20 }), related, deletionImpact: deletionImpact(db, id),
  };
}

export function overview(db: Db, version: string, storage: StorageInfo): OverviewData {
  const projects = listProjects(db, 1000);
  const findings = zero(); const overall: OverviewData['overall'] = {};
  for (const p of projects) {
    for (const k of Object.keys(findings) as (keyof SeverityCounts)[]) findings[k] += p.findings[k];
    if (p.overall) overall[p.overall] = (overall[p.overall] ?? 0) + 1;
  }
  const im = db.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN state NOT IN ('completed','failed','rejected') THEN 1 ELSE 0 END) AS running,
      SUM(CASE WHEN state = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN state = 'failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN state = 'rejected' THEN 1 ELSE 0 END) AS rejected, MAX(started_at) AS last FROM imports`).get() as Row;
  const recent = (db.prepare('SELECT id, ts, actor, action, target_type, target_id, outcome FROM audit_events ORDER BY id DESC LIMIT 12').all() as Row[])
    .map((e): AuditEventItem => ({ id: Number(e.id), ts: String(e.ts), actor: String(e.actor), action: String(e.action), targetType: (e.target_type as string) ?? null, targetId: (e.target_id as string) ?? null, outcome: String(e.outcome) }));
  return {
    version, rulesVersion: RULES_VERSION,
    projects: { total: projects.length, github: projects.filter((p) => p.sourceType === 'github').length, zip: projects.filter((p) => p.sourceType === 'zip').length, stale: projects.filter((p) => p.rulesVersion !== null && p.rulesVersion !== RULES_VERSION).length },
    imports: { total: Number(im.total ?? 0), running: Number(im.running ?? 0), completed: Number(im.completed ?? 0), failed: Number(im.failed ?? 0), rejected: Number(im.rejected ?? 0), lastAt: (im.last as string) ?? null },
    findings, overall, storage, recent,
  };
}

export interface SnapshotDiff { from: number; to: number; added: string[]; removed: string[]; modified: string[]; unchanged: number; counts: { added: number; removed: number; modified: number } }

/**
 * Comparação técnica entre duas versões do MESMO projeto, pelo inventário (caminho + SHA-256) gravado na importação.
 * Não lê os arquivos (nem do snapshot comercial): usa só metadados. Arquivos sem hash conhecido contam como alterados.
 */
export function compareSnapshots(db: Db, projectId: number, from: number, to: number, limit = 200): SnapshotDiff | null {
  const own = db.prepare('SELECT COUNT(*) AS n FROM snapshots WHERE project_id = ? AND id IN (?, ?)').get(projectId, from, to) as { n: number };
  if (own.n !== (from === to ? 1 : 2)) return null;
  const files = (sid: number) => new Map((db.prepare('SELECT path, sha256 FROM files WHERE snapshot_id = ?').all(sid) as { path: string; sha256: string | null }[]).map((r) => [r.path, r.sha256]));
  const a = files(from); const b = files(to);
  const added: string[] = []; const removed: string[] = []; const modified: string[] = []; let unchanged = 0;
  for (const [p, h] of b) { if (!a.has(p)) added.push(p); else if (!h || a.get(p) !== h) modified.push(p); else unchanged++; }
  for (const p of a.keys()) if (!b.has(p)) removed.push(p);
  const sort = (x: string[]) => x.sort().slice(0, limit);
  return { from, to, added: sort(added), removed: sort(removed), modified: sort(modified), unchanged, counts: { added: added.length, removed: removed.length, modified: modified.length } };
}
