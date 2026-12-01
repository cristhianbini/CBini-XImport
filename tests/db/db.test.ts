import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { openDb, migrate, backupDb, appendAudit, verifyAuditChain } from '../../db/index.ts';
import { ensureDefaults, getSetting, logicalStorageLimit, slugify } from '../../db/repo.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';
import { FAKE_SERVICE_JWT, CANARIES } from '../helpers/fixture.ts';

const work = await makeTmp();
after(() => cleanTmp(work));

test('migrate cria o schema, é idempotente e usa WAL + foreign keys', () => {
  const file = path.join(work, 'a.db');
  const db = openDb(file);
  const applied = migrate(db);
  assert.deepEqual(applied.slice(0, 3), ['0001_init.sql', '0002_versions.sql', '0003_auth_projects.sql']);
  assert.deepEqual(applied, [...applied].sort(), 'aplicadas em ordem');
  assert.deepEqual(migrate(db), []);
  assert.equal((db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode, 'wal');
  assert.equal((db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys, 1);
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
  for (const t of ['import_steps', 'users', 'projects', 'imports', 'snapshots', 'files', 'dependencies', 'findings', 'env_refs', 'diagnostics', 'plans', 'plan_steps', 'approvals', 'audit_events', 'jobs', 'settings']) assert.ok(tables.includes(t), t);
  db.close();
});

test('schema não tem coluna capaz de guardar VALOR de variável/segredo', () => {
  const db = openDb(':memory:'); migrate(db);
  const cols = (db.prepare("SELECT m.name AS t, p.name AS c FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type='table' AND m.name = 'env_refs'").all() as { t: string; c: string }[]).map((r) => r.c);
  assert.ok(!cols.some((c) => /^(value|secret|token|password)/i.test(c)), cols.join(','));
  db.close();
});

test('migration alterada após aplicada é detectada', () => {
  const db = openDb(':memory:'); migrate(db);
  db.prepare('UPDATE schema_migrations SET checksum = ? WHERE version = ?').run('x', '0001_init.sql');
  assert.throws(() => migrate(db), /alterada/);
  db.close();
});

test('constraints: estados inválidos e chaves estrangeiras são rejeitados', () => {
  const db = openDb(':memory:'); migrate(db);
  assert.throws(() => db.prepare("INSERT INTO projects (slug, name, source_type, state) VALUES ('a','A','zip','xyz')").run());
  assert.throws(() => db.prepare("INSERT INTO projects (slug, name, source_type) VALUES ('../x','A','zip')").run());
  assert.throws(() => db.prepare("INSERT INTO findings (snapshot_id, code, detector, severity, category, title) VALUES (999,'c','d','high','x','t')").run());
  db.close();
});

test('auditoria: encadeamento de hash, append-only e detecção de adulteração', () => {
  const db = openDb(':memory:'); migrate(db);
  appendAudit(db, { actor: 'admin@cbini', action: 'import.started', outcome: 'ok' });
  appendAudit(db, { actor: 'admin@cbini', action: 'import.rejected', targetType: 'import', targetId: 1, outcome: 'rejected', detail: { code: 'PATH_TRAVERSAL' } });
  appendAudit(db, { actor: 'admin@cbini', action: 'approval.granted', outcome: 'ok' });
  assert.deepEqual(verifyAuditChain(db), { ok: true, count: 3 });
  assert.throws(() => db.exec("UPDATE audit_events SET actor = 'x' WHERE id = 1"), /append-only/);
  assert.throws(() => db.exec('DELETE FROM audit_events WHERE id = 1'), /append-only/);
  db.exec('DROP TRIGGER audit_events_no_update');
  db.exec("UPDATE audit_events SET outcome = 'ok' WHERE id = 2");
  const v = verifyAuditChain(db);
  assert.equal(v.ok, false); assert.equal(v.brokenAt, 2);
  db.close();
});

test('auditoria redige segredos mesmo se passados por engano em detail', () => {
  const db = openDb(':memory:'); migrate(db);
  appendAudit(db, { actor: 'a', action: 'x', outcome: 'error', detail: `falha com ${FAKE_SERVICE_JWT} e postgres://u:${CANARIES[3]}@h/db` });
  const row = db.prepare('SELECT detail FROM audit_events').get() as { detail: string };
  assert.ok(!row.detail.includes('eyJ') && !row.detail.includes(CANARIES[3]));
  assert.ok(row.detail.includes('REDACTED'));
  db.close();
});

test('backup consistente em modo WAL: inclui dados ainda não checkpointados e preserva integridade', async () => {
  const file = path.join(work, 'live.db');
  const db = openDb(file); migrate(db);
  db.exec('PRAGMA wal_autocheckpoint = 0');
  for (let i = 0; i < 200; i++) appendAudit(db, { actor: 'a', action: `evento.${i}`, outcome: 'ok' });
  const walSize = (await stat(file + '-wal')).size;
  assert.ok(walSize > 0, 'há dados pendentes no WAL');

  const raw = new DatabaseSync(file, { readOnly: true });
  void raw.close();

  const dest = path.join(work, 'backup.db');
  const b = await backupDb(db, dest);
  assert.equal(b.sha256.length, 64);
  assert.equal((await stat(dest)).mode & 0o777, 0o400);
  await assert.rejects(backupDb(db, dest), /já existe/);

  const copy = new DatabaseSync(dest, { readOnly: true });
  assert.equal((copy.prepare('SELECT COUNT(*) AS n FROM audit_events').get() as { n: number }).n, 200);
  assert.deepEqual(verifyAuditChain(copy as never), { ok: true, count: 200 });
  copy.close();
  // backup é um único arquivo (sem -wal/-shm dependentes)
  await assert.rejects(stat(dest + '-wal'));
  db.close();
});

test('configurações: limite lógico global (3 GiB) e override por projeto', () => {
  const db = openDb(':memory:'); migrate(db); ensureDefaults(db);
  assert.equal(logicalStorageLimit(db), 3 * 1024 ** 3);
  assert.equal(getSetting<{ maxEntries: number }>(db, 'import.limits')!.maxEntries, 20000);
  db.prepare("INSERT INTO settings (scope, scope_id, key, value, updated_by) VALUES ('project','7','storage.logical_limit_bytes','5000','admin')").run();
  assert.equal(logicalStorageLimit(db, 7), 5000);
  assert.equal(logicalStorageLimit(db, 8), 3 * 1024 ** 3);
  db.close();
});

test('slugify', () => {
  assert.equal(slugify('Meu Sistema Ótimo!'), 'meu-sistema-otimo');
  assert.equal(slugify('../../etc'), 'etc');
  assert.equal(slugify('!!!'), 'projeto');
});

test('sanidade: arquivo do banco tem permissão restrita', async () => {
  const f = path.join(work, 'perm.db'); openDb(f).close();
  assert.equal((await stat(f)).mode & 0o077, 0);
  void readFile;
});

test('migração 0.2.x → 0.3.0: dados legados preservados e preenchidos (versão vigente, chave de origem, linha do tempo)', async () => {
  const { readFileSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const db = openDb(':memory:');
  const sql1 = readFileSync(path.join(import.meta.dirname, '../../db/migrations/0001_init.sql'), 'utf8');
  db.exec('CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT');
  db.exec(sql1);
  db.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run('0001_init.sql', createHash('sha256').update(sql1).digest('hex'), 'legacy');
  // Estado observado na 0.2.1: três importações do mesmo repositório, mesmo snapshot.
  for (let i = 1; i <= 3; i++) {
    db.prepare("INSERT INTO projects (slug, name, source_type, source_ref, state) VALUES (?, 'T', 'github', 'Octocat/Hello-World', 'planned')").run(`t-${i}`);
    db.prepare("INSERT INTO imports (project_id, kind, ref, actor, state) VALUES (?, 'github', 'u', 'a', 'completed')").run(i);
    db.prepare("INSERT INTO snapshots (project_id, import_id, content_hash, path, total_bytes, file_count) VALUES (?, ?, 'h1', '/x', 13, 1)").run(i, i);
  }
  assert.equal(migrate(db)[0], '0002_versions.sql');
  const p = db.prepare('SELECT id, current_snapshot_id, source_key FROM projects ORDER BY id').all() as { id: number; current_snapshot_id: number; source_key: string }[];
  assert.deepEqual(p.map((x) => x.current_snapshot_id), [1, 2, 3]);
  assert.ok(p.every((x) => x.source_key === 'github:octocat/hello-world'));
  const im = db.prepare('SELECT outcome, snapshot_id, content_hash FROM imports ORDER BY id').all() as { outcome: string; snapshot_id: number; content_hash: string }[];
  assert.ok(im.every((x, i) => x.outcome === 'created' && x.snapshot_id === i + 1 && x.content_hash === 'h1'));
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number }).n, 3, 'nenhum projeto removido');
  db.close();
});
