import type { Db } from './index.ts';
import type { ScanResult } from '../scan/types.ts';
import { DEFAULT_LIMITS } from '../safe/limits.ts';

export const DEFAULT_LOGICAL_STORAGE_BYTES = 3 * 1024 * 1024 * 1024;
export const TERMINAL_IMPORT_STATES = ['completed', 'failed', 'rejected'] as const;

export function slugify(name: string): string {
  const s = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return s || 'projeto';
}

export function ensureDefaults(db: Db, actor = 'system'): void {
  const ins = db.prepare('INSERT OR IGNORE INTO settings (scope, scope_id, key, value, updated_by) VALUES (?,?,?,?,?)');
  ins.run('global', '', 'storage.logical_limit_bytes', JSON.stringify(DEFAULT_LOGICAL_STORAGE_BYTES), actor);
  ins.run('global', '', 'import.limits', JSON.stringify(DEFAULT_LIMITS), actor);
}

export function getSetting<T>(db: Db, key: string, scope: 'global' | 'environment' | 'project' = 'global', scopeId = ''): T | undefined {
  const r = db.prepare('SELECT value FROM settings WHERE scope = ? AND scope_id = ? AND key = ?').get(scope, scopeId, key) as { value: string } | undefined;
  return r ? (JSON.parse(r.value) as T) : undefined;
}

/** Limite lógico efetivo: o do projeto (se houver), senão o global. Alterações devem passar por aprovação humana. */
export function logicalStorageLimit(db: Db, projectId?: number): number {
  return (projectId !== undefined ? getSetting<number>(db, 'storage.logical_limit_bytes', 'project', String(projectId)) : undefined)
    ?? getSetting<number>(db, 'storage.logical_limit_bytes') ?? DEFAULT_LOGICAL_STORAGE_BYTES;
}

/** Bytes físicos usados por snapshots. Snapshots são deduplicados por conteúdo: cada hash conta uma vez. */
export function storageUsedBytes(db: Db): number {
  const r = db.prepare('SELECT COALESCE(SUM(total_bytes), 0) AS n FROM (SELECT content_hash, MAX(total_bytes) AS total_bytes FROM snapshots GROUP BY content_hash)').get() as { n: number };
  return r.n;
}

/** Chave de origem normalizada. GitHub é case-insensitive para dono/repositório; a ref fica fora da chave. */
export function githubSourceKey(owner: string, repo: string): string {
  return `github:${owner.toLowerCase()}/${repo.toLowerCase().replace(/\.git$/, '')}`;
}

export interface NewImport { kind: 'github' | 'zip'; ref?: string; actor: string; name?: string; mode?: 'new' | 'version'; targetProjectId?: number }

export function createImport(db: Db, i: NewImport): number {
  const id = Number(db.prepare('INSERT INTO imports (kind, ref, actor, name, mode, target_project_id) VALUES (?,?,?,?,?,?)')
    .run(i.kind, i.ref ?? null, i.actor, i.name?.slice(0, 120) ?? null, i.mode ?? 'new', i.targetProjectId ?? null).lastInsertRowid);
  db.prepare('INSERT INTO import_steps (import_id, state) VALUES (?, ?)').run(id, 'queued');
  return id;
}

type ImportCols = Partial<{ state: string; commit_sha: string | null; archive_sha256: string; failure_code: string; failure_message: string; bytes: number; file_count: number; duration_ms: number; project_id: number; content_hash: string; outcome: string; snapshot_id: number; finished: boolean }>;

/** Atualiza a importação; cada mudança de `state` também vira um passo na linha do tempo (import_steps). */
export function updateImport(db: Db, id: number, f: ImportCols): void {
  const { finished, ...cols } = f;
  const keys = Object.keys(cols);
  const sets = keys.map((k) => `${k} = ?`);
  if (finished) sets.push("finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')");
  if (sets.length === 0) return;
  db.prepare(`UPDATE imports SET ${sets.join(', ')} WHERE id = ?`).run(...(keys.map((k) => (cols as Record<string, string | number | null>)[k]) as (string | number | null)[]), id);
  if (f.state) db.prepare('INSERT INTO import_steps (import_id, state) VALUES (?, ?)').run(id, f.state);
}

/**
 * Importações que estavam em andamento quando o processo terminou não têm como continuar (o trabalho era em memória).
 * São marcadas como falhas explícitas, para que a interface nunca mostre "processando" para sempre.
 */
export function recoverInterruptedImports(db: Db): number[] {
  const rows = db.prepare(`SELECT id FROM imports WHERE state NOT IN ('completed','failed','rejected')`).all() as { id: number }[];
  for (const r of rows) updateImport(db, r.id, { state: 'failed', failure_code: 'INTERRUPTED', failure_message: 'O servidor foi encerrado durante a importação. Importe novamente.', finished: true });
  return rows.map((r) => r.id);
}

export interface DuplicateCandidate { projectId: number; slug: string; name: string; reason: 'same_source' | 'same_archive' | 'same_content'; sourceRef: string | null; createdAt: string; currentSnapshotHash: string | null; versions: number }

/** Procura projetos que provavelmente representam o mesmo software (mesma origem, mesmo arquivo ou mesmo conteúdo). */
export function findDuplicates(db: Db, q: { sourceKey?: string; archiveSha256?: string; contentHash?: string }): DuplicateCandidate[] {
  const out = new Map<number, DuplicateCandidate>();
  const base = `SELECT p.id AS projectId, p.slug, p.name, p.source_ref AS sourceRef, p.created_at AS createdAt,
      (SELECT content_hash FROM snapshots s WHERE s.id = p.current_snapshot_id) AS currentSnapshotHash,
      (SELECT COUNT(*) FROM snapshots s WHERE s.project_id = p.id) AS versions FROM projects p WHERE p.archived_at IS NULL`;
  const add = (rows: unknown[], reason: DuplicateCandidate['reason']) => { for (const r of rows as Omit<DuplicateCandidate, 'reason'>[]) if (!out.has(r.projectId)) out.set(r.projectId, { ...r, reason }); };
  if (q.contentHash) add(db.prepare(`${base} AND p.id IN (SELECT project_id FROM snapshots WHERE content_hash = ?) ORDER BY p.id`).all(q.contentHash), 'same_content');
  if (q.archiveSha256) add(db.prepare(`${base} AND p.id IN (SELECT project_id FROM imports WHERE archive_sha256 = ? AND state = 'completed' AND project_id IS NOT NULL) ORDER BY p.id`).all(q.archiveSha256), 'same_archive');
  if (q.sourceKey) add(db.prepare(`${base} AND p.source_key = ? ORDER BY p.id`).all(q.sourceKey), 'same_source');
  return [...out.values()];
}

function uniqueSlug(db: Db, base: string): string {
  let slug = base; let n = 1;
  while (db.prepare('SELECT 1 FROM projects WHERE slug = ?').get(slug)) slug = `${base.slice(0, 44)}-${++n}`;
  return slug;
}

export interface SnapshotInput { contentHash: string; path: string; totalBytes: number; hashes: Map<string, string> }

/** Grava inventário + análise de UM snapshot. Todas as linhas ficam presas ao snapshot_id (isolamento lógico por projeto). */
function writeAnalysis(db: Db, snapshotId: number, scan: ScanResult, hashes?: Map<string, string>): number {
  const insFile = db.prepare('INSERT INTO files (snapshot_id, path, size, sha256, category, language) VALUES (?,?,?,?,?,?)');
  for (const f of scan.inventory) insFile.run(snapshotId, f.path, f.size, hashes?.get(f.path) ?? null, f.category, f.language);

  const insDep = db.prepare('INSERT INTO dependencies (snapshot_id, file, name, version, section, is_supabase, is_lovable) VALUES (?,?,?,?,?,?,?)');
  for (const d of scan.deps.packages) insDep.run(snapshotId, d.file, d.name, d.version, d.section, d.supabase ? 1 : 0, d.lovable ? 1 : 0);

  const insFind = db.prepare('INSERT INTO findings (snapshot_id, code, detector, severity, category, title, file, line, detail, recommendation, credential_class) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  for (const f of scan.findings) insFind.run(snapshotId, f.code, f.detector, f.severity, f.category, f.title, f.file ?? null, f.line ?? null, f.detail ?? null, f.recommendation ?? null, f.credentialClass ?? null);

  const insEnv = db.prepare('INSERT INTO env_refs (snapshot_id, name, sources, locations, defined_in_dotenv, dotenv_has_value, client_exposed, supabase_related, classification, example_only) VALUES (?,?,?,?,?,?,?,?,?,?)');
  for (const e of scan.env) insEnv.run(snapshotId, e.name, JSON.stringify(e.sources), JSON.stringify(e.locations), e.definedInDotenv ? 1 : 0, e.dotenvHasValue ? 1 : 0, e.clientExposed ? 1 : 0, e.supabaseRelated ? 1 : 0, e.classification, e.exampleOnly ? 1 : 0);

  const summary = {
    capabilities: scan.diagnostic.capabilities, limitations: scan.diagnostic.limitations, stats: scan.stats,
    deps: { ...scan.deps, packages: undefined }, architecture: scan.architecture, technologies: scan.technologies, skippedSensitive: scan.skippedSensitive, planNotes: scan.planNotes,
  };
  const diagnosticId = Number(db.prepare('INSERT INTO diagnostics (snapshot_id, rules_version, overall, stack_json, supabase_json, summary_json) VALUES (?,?,?,?,?,?)')
    .run(snapshotId, scan.rulesVersion, scan.diagnostic.overall, JSON.stringify(scan.stack), JSON.stringify(scan.supabase), JSON.stringify(summary)).lastInsertRowid);
  const planId = Number(db.prepare('INSERT INTO plans (diagnostic_id) VALUES (?)').run(diagnosticId).lastInsertRowid);
  const insStep = db.prepare('INSERT INTO plan_steps (plan_id, step_key, phase, phase_title, title, description, capability, effort, requires_approval) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const s of scan.plan) insStep.run(planId, s.id, s.phase, s.phaseTitle, s.title, s.description, s.capability, s.effort, s.requiresApproval ? 1 : 0);
  return diagnosticId;
}

function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export interface SaveInput {
  importId: number; name: string; sourceType: 'github' | 'zip'; sourceRef?: string; sourceKey?: string;
  mode?: 'new' | 'version'; targetProjectId?: number; snapshot: SnapshotInput; scan: ScanResult;
}
export interface SaveOutcome { projectId: number; snapshotId: number; slug: string; outcome: 'created' | 'new_version' | 'unchanged' }

/**
 * Persiste o resultado em UMA transação.
 * mode = 'new'     → cria projeto independente.
 * mode = 'version' → acrescenta uma versão (snapshot) ao projeto alvo e a torna vigente; as anteriores ficam para rollback.
 *                    Conteúdo idêntico a uma versão já existente do projeto não cria linhas novas (outcome = 'unchanged').
 */
export function saveImportResult(db: Db, a: SaveInput): SaveOutcome {
  return tx(db, () => {
    let projectId: number; let slug: string;
    if (a.mode === 'version') {
      const p = db.prepare('SELECT id, slug FROM projects WHERE id = ?').get(a.targetProjectId ?? -1) as { id: number; slug: string } | undefined;
      if (!p) throw new Error('Projeto alvo da nova versão não existe');
      projectId = p.id; slug = p.slug;
      const same = db.prepare('SELECT id FROM snapshots WHERE project_id = ? AND content_hash = ?').get(projectId, a.snapshot.contentHash) as { id: number } | undefined;
      if (same) return { projectId, snapshotId: same.id, slug, outcome: 'unchanged' as const };
    } else {
      slug = uniqueSlug(db, slugify(a.name));
      projectId = Number(db.prepare("INSERT INTO projects (slug, name, source_type, source_ref, source_key, state) VALUES (?,?,?,?,?, 'planned')")
        .run(slug, a.name.slice(0, 120), a.sourceType, a.sourceRef ?? null, a.sourceKey ?? null).lastInsertRowid);
    }
    const snapshotId = Number(db.prepare('INSERT INTO snapshots (project_id, import_id, content_hash, path, total_bytes, file_count) VALUES (?,?,?,?,?,?)')
      .run(projectId, a.importId, a.snapshot.contentHash, a.snapshot.path, a.snapshot.totalBytes, a.scan.stats.files).lastInsertRowid);
    writeAnalysis(db, snapshotId, a.scan, a.snapshot.hashes);
    // Marco do ciclo de vida: toda versão importada é registrada como "imported" (o snapshot original nunca muda).
    db.prepare("INSERT INTO project_baselines (project_id, snapshot_id, kind, label, source, recorded_by) VALUES (?,?,'imported',?,'import','system')").run(projectId, snapshotId, `Importação #${a.importId}`);
    db.prepare("UPDATE projects SET current_snapshot_id = ?, source_ref = COALESCE(?, source_ref), source_key = COALESCE(source_key, ?), state = 'planned', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
      .run(snapshotId, a.sourceRef ?? null, a.sourceKey ?? null, projectId);
    return { projectId, snapshotId, slug, outcome: a.mode === 'version' ? 'new_version' as const : 'created' as const };
  });
}

/**
 * Reanálise estática de um snapshot existente (ex.: após evolução das regras). O snapshot não muda.
 * Inventário/achados/variáveis do snapshot são substituídos; diagnósticos de outras versões de regras são preservados.
 */
export function replaceAnalysis(db: Db, snapshotId: number, scan: ScanResult): number {
  return tx(db, () => {
    const prevHashes = new Map((db.prepare('SELECT path, sha256 FROM files WHERE snapshot_id = ?').all(snapshotId) as { path: string; sha256: string | null }[])
      .filter((r) => r.sha256).map((r) => [r.path, r.sha256 as string]));
    for (const t of ['files', 'dependencies', 'findings', 'env_refs']) db.prepare(`DELETE FROM ${t} WHERE snapshot_id = ?`).run(snapshotId);
    db.prepare('DELETE FROM diagnostics WHERE snapshot_id = ? AND rules_version = ?').run(snapshotId, scan.rulesVersion);
    return writeAnalysis(db, snapshotId, scan, prevHashes);
  });
}

/** Define a versão vigente do projeto (rollback/avanço). Somente snapshots DO PRÓPRIO projeto são aceitos. */
export function setCurrentSnapshot(db: Db, projectId: number, snapshotId: number): boolean {
  const ok = db.prepare('SELECT 1 FROM snapshots WHERE id = ? AND project_id = ?').get(snapshotId, projectId);
  if (!ok) return false;
  db.prepare("UPDATE projects SET current_snapshot_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(snapshotId, projectId);
  return true;
}

/**
 * Impacto de uma exclusão futura (somente leitura; a exclusão em si NÃO existe na 0.3.0).
 * Um diretório de snapshot só pode ser removido quando nenhum outro projeto o referencia.
 */
export function deletionImpact(db: Db, projectId: number): { snapshots: number; exclusiveHashes: string[]; sharedHashes: string[]; reclaimableBytes: number } {
  const rows = db.prepare(`SELECT s.content_hash AS h, MAX(s.total_bytes) AS b,
      (SELECT COUNT(*) FROM snapshots o WHERE o.content_hash = s.content_hash AND o.project_id <> ?) AS others
    FROM snapshots s WHERE s.project_id = ? GROUP BY s.content_hash`).all(projectId, projectId) as { h: string; b: number; others: number }[];
  const exclusive = rows.filter((r) => r.others === 0);
  return {
    snapshots: (db.prepare('SELECT COUNT(*) AS n FROM snapshots WHERE project_id = ?').get(projectId) as { n: number }).n,
    exclusiveHashes: exclusive.map((r) => r.h), sharedHashes: rows.filter((r) => r.others > 0).map((r) => r.h),
    reclaimableBytes: exclusive.reduce((n, r) => n + r.b, 0),
  };
}

// ---- Gestão de projetos (0.4.0) ----------------------------------------------

export function renameProject(db: Db, projectId: number, name: string): void {
  db.prepare("UPDATE projects SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(name.slice(0, 120), projectId);
}

/** Lixeira: o projeto some das listas, mas nada é apagado e pode ser restaurado. */
export function archiveProject(db: Db, projectId: number, archived: boolean): void {
  db.prepare(`UPDATE projects SET archived_at = ${archived ? "strftime('%Y-%m-%dT%H:%M:%fZ','now')" : 'NULL'}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(projectId);
}

/**
 * Exclusão definitiva (somente de projeto já arquivado). Em UMA transação remove o projeto e, por cascata, suas versões e
 * análises. Retorna os diretórios de snapshot que ficaram SEM nenhuma referência — só esses podem ser apagados do disco.
 * Snapshots compartilhados com outros projetos (mesmo conteúdo) são preservados.
 */
export function purgeProject(db: Db, projectId: number): { orphanDirs: { hash: string; path: string; bytes: number }[]; versions: number } {
  return tx(db, () => {
    const p = db.prepare('SELECT archived_at FROM projects WHERE id = ?').get(projectId) as { archived_at: string | null } | undefined;
    if (!p) throw new Error('Projeto não encontrado');
    if (!p.archived_at) throw new Error('Somente projetos na lixeira podem ser excluídos definitivamente');
    const snaps = db.prepare('SELECT content_hash AS hash, path, total_bytes AS bytes FROM snapshots WHERE project_id = ?').all(projectId) as { hash: string; path: string; bytes: number }[];
    db.prepare('UPDATE imports SET snapshot_id = NULL WHERE snapshot_id IN (SELECT id FROM snapshots WHERE project_id = ?)').run(projectId);
    // agent_assignments não tem FK (project_id 0 = global): limpar as sobreposições do projeto explicitamente.
    db.prepare('DELETE FROM agent_assignments WHERE project_id = ?').run(projectId);
    db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
    const stillUsed = db.prepare('SELECT 1 FROM snapshots WHERE content_hash = ? LIMIT 1');
    const seen = new Set<string>();
    const orphanDirs = snaps.filter((s) => !seen.has(s.hash) && seen.add(s.hash) && !stillUsed.get(s.hash));
    return { orphanDirs, versions: snaps.length };
  });
}
