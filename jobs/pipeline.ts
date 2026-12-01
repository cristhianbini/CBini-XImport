import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Db } from '../db/index.ts';
import { appendAudit } from '../db/index.ts';
import { createImport, updateImport, saveImportResult, logicalStorageLimit, storageUsedBytes, githubSourceKey, type NewImport } from '../db/repo.ts';
import { extractZip, promoteSnapshot, SafeError, sha256File, computeStorage, resolveLimits, parseGithubUrl, githubArchiveUrl, downloadToFile, resolveCommitSha } from '../safe/index.ts';
import type { Limits, SafeGetOptions } from '../safe/index.ts';
import { scanProject, scanDirectory, redactSecrets } from '../scan/index.ts';

export interface PipelineCtx { db: Db; dataDir: string; actor: string; limits?: Partial<Limits>; net?: SafeGetOptions; storageReserveBytes?: number }
export interface ImportOutcome { importId: number; projectId: number; snapshotId: number; slug: string; reused: boolean; outcome: 'created' | 'new_version' | 'unchanged' }
export interface Target { mode?: 'new' | 'version'; targetProjectId?: number }

const dirs = (dataDir: string) => ({ tmp: path.join(dataDir, 'tmp'), snapshots: path.join(dataDir, 'snapshots') });

async function processArchive(ctx: PipelineCtx, importId: number, archivePath: string, meta: { name: string; kind: 'github' | 'zip'; ref?: string; sourceKey?: string } & Target): Promise<ImportOutcome> {
  const { db } = ctx;
  const t0 = Date.now();
  const d = dirs(ctx.dataDir);
  await mkdir(d.tmp, { recursive: true, mode: 0o700 });

  updateImport(db, importId, { state: 'validating' });
  const limits = resolveLimits(ctx.limits);
  const storage = await computeStorage(ctx.dataDir, logicalStorageLimit(db), storageUsedBytes(db), ctx.storageReserveBytes);
  if (storage.effectiveRemainingBytes <= 0) throw new SafeError('QUOTA_EXCEEDED', `Armazenamento esgotado (limite ${storage.limitedBy})`);
  limits.maxTotalBytes = Math.min(limits.maxTotalBytes, storage.effectiveRemainingBytes);

  const archiveSha = await sha256File(archivePath);
  updateImport(db, importId, { state: 'extracting', archive_sha256: archiveSha });
  const tmpTree = path.join(d.tmp, `import-${importId}`);
  const extracted = await extractZip(archivePath, tmpTree, { limits });

  const snap = await promoteSnapshot(tmpTree, d.snapshots, extracted.files);
  updateImport(db, importId, { state: 'scanning', content_hash: snap.id });
  const scanFiles = await scanDirectory(path.join(snap.dir, 'tree'));
  const scan = await scanProject(scanFiles, { sensitive: extracted.sensitive });

  updateImport(db, importId, { state: 'reporting' });
  const saved = saveImportResult(db, {
    importId, name: meta.name, sourceType: meta.kind, sourceRef: meta.ref, sourceKey: meta.sourceKey, mode: meta.mode, targetProjectId: meta.targetProjectId,
    snapshot: { contentHash: snap.id, path: snap.dir, totalBytes: snap.manifest.totalBytes, hashes: new Map(extracted.files.map((f) => [f.path, f.sha256])) },
    scan,
  });
  updateImport(db, importId, { state: 'completed', project_id: saved.projectId, snapshot_id: saved.snapshotId, outcome: saved.outcome, bytes: extracted.totalBytes, file_count: extracted.files.length, duration_ms: Date.now() - t0, finished: true });
  appendAudit(db, { actor: ctx.actor, action: 'import.completed', targetType: 'project', targetId: saved.projectId, outcome: 'ok', detail: { importId, outcome: saved.outcome, files: extracted.files.length, bytes: extracted.totalBytes, skipped: extracted.skipped.length, snapshot: snap.id, reused: snap.reused } });
  return { importId, projectId: saved.projectId, snapshotId: saved.snapshotId, slug: saved.slug, reused: snap.reused, outcome: saved.outcome };
}

async function guarded(ctx: PipelineCtx, importId: number, run: () => Promise<ImportOutcome>): Promise<ImportOutcome> {
  try {
    return await run();
  } catch (e) {
    const safe = e instanceof SafeError;
    const message = safe ? redactSecrets(e.message) : 'Falha interna durante a importação';
    updateImport(ctx.db, importId, { state: safe ? 'rejected' : 'failed', failure_code: safe ? e.code : 'INTERNAL', failure_message: message, finished: true });
    appendAudit(ctx.db, { actor: ctx.actor, action: safe ? 'import.rejected' : 'import.failed', targetType: 'import', targetId: importId, outcome: safe ? 'rejected' : 'error', detail: { code: safe ? e.code : 'INTERNAL', message } });
    throw e;
  } finally {
    await rm(path.join(dirs(ctx.dataDir).tmp, `import-${importId}`), { recursive: true, force: true }).catch(() => {});
  }
}

/** Registra a importação (estado 'queued') e audita o início. A execução é feita por runZipImport/runGithubImport. */
export function beginImport(ctx: PipelineCtx, i: Omit<NewImport, 'actor'>): number {
  const importId = createImport(ctx.db, { ...i, actor: ctx.actor });
  appendAudit(ctx.db, { actor: ctx.actor, action: 'import.started', targetType: 'import', targetId: importId, outcome: 'ok', detail: { kind: i.kind, mode: i.mode ?? 'new', targetProjectId: i.targetProjectId ?? null } });
  return importId;
}

export function runZipImport(ctx: PipelineCtx, importId: number, input: { zipPath: string; name: string; originalName?: string } & Target): Promise<ImportOutcome> {
  return guarded(ctx, importId, () => processArchive(ctx, importId, input.zipPath, { name: input.name, kind: 'zip', ref: input.originalName, mode: input.mode, targetProjectId: input.targetProjectId }));
}

/** GitHub PÚBLICO (sem tokens). Aceita apenas github.com/{dono}/{repo}[/tree/{ref}]. */
export function runGithubImport(ctx: PipelineCtx, importId: number, input: { url: string; name?: string } & Target): Promise<ImportOutcome> {
  return guarded(ctx, importId, async () => {
    const g = parseGithubUrl(input.url);
    updateImport(ctx.db, importId, { state: 'fetching' });
    const limits = resolveLimits(ctx.limits);
    const d = dirs(ctx.dataDir);
    await mkdir(d.tmp, { recursive: true, mode: 0o700 });
    const file = path.join(d.tmp, `download-${importId}.zip`);
    try {
      await downloadToFile(githubArchiveUrl(g), file, limits.maxArchiveBytes, { ...ctx.net, timeoutMs: limits.timeoutMs });
      const commitSha = await resolveCommitSha(g, ctx.net);
      updateImport(ctx.db, importId, { commit_sha: commitSha });
      return await processArchive(ctx, importId, file, { name: input.name ?? g.repo, kind: 'github', ref: `${g.owner}/${g.repo}${g.ref ? `@${g.ref}` : ''}`, sourceKey: githubSourceKey(g.owner, g.repo), mode: input.mode, targetProjectId: input.targetProjectId });
    } finally {
      await rm(file, { force: true });
    }
  });
}

/** Atalhos síncronos (criar + executar) usados em testes e scripts. */
export async function importZip(ctx: PipelineCtx, input: { zipPath: string; name: string; originalName?: string } & Target): Promise<ImportOutcome> {
  return runZipImport(ctx, beginImport(ctx, { kind: 'zip', ref: input.originalName, name: input.name, mode: input.mode, targetProjectId: input.targetProjectId }), input);
}
export async function importGithub(ctx: PipelineCtx, input: { url: string; name?: string } & Target): Promise<ImportOutcome> {
  return runGithubImport(ctx, beginImport(ctx, { kind: 'github', ref: input.url.slice(0, 300), name: input.name, mode: input.mode, targetProjectId: input.targetProjectId }), input);
}
