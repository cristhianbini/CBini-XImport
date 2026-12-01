import { DatabaseSync, backup } from 'node:sqlite';
import { readdirSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { redactSecrets } from '../scan/secrets.ts';
import { sha256File } from '../safe/hash.ts';

export type Db = DatabaseSync;
const MIGRATIONS_DIR = path.join(import.meta.dirname, 'migrations');
const GENESIS = '0'.repeat(64);

export function openDb(file: string): Db {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  if (file !== ':memory:') try { chmodSync(file, 0o600); } catch { /* best effort */ }
  return db;
}

export function migrate(db: Db): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT');
  const applied = new Map((db.prepare('SELECT version, checksum FROM schema_migrations').all() as { version: string; checksum: string }[]).map((r) => [r.version, r.checksum]));
  const done: string[] = [];
  for (const f of readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('.sql')).sort()) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    const prev = applied.get(f);
    if (prev) {
      if (prev !== checksum) throw new Error(`Migration ${f} foi alterada após aplicada`);
      continue;
    }
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, ?)').run(f, checksum, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    done.push(f);
  }
  return done;
}

/**
 * Backup consistente de um banco em modo WAL usando a API de backup online do SQLite
 * (nunca copie apenas o arquivo .db: dados recentes podem estar no -wal).
 * O destino não pode existir; a cópia é verificada (integrity_check) e fica em um único arquivo.
 */
export async function backupDb(db: Db, dest: string): Promise<{ path: string; bytes: number; sha256: string }> {
  if (existsSync(dest)) throw new Error('Destino de backup já existe (não sobrescreve)');
  await backup(db, dest);
  const copy = new DatabaseSync(dest);
  try {
    const rows = copy.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
    if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw new Error('Backup falhou na verificação de integridade');
    copy.exec('PRAGMA journal_mode = DELETE');
  } finally { copy.close(); }
  chmodSync(dest, 0o400);
  return { path: dest, bytes: (await stat(dest)).size, sha256: await sha256File(dest) };
}

export interface AuditInput {
  actor: string; action: string; targetType?: string; targetId?: string | number;
  outcome: 'ok' | 'denied' | 'rejected' | 'error'; detail?: unknown;
}

const auditHash = (prev: string, f: Record<string, unknown>) => crypto.createHash('sha256').update(prev + JSON.stringify(f)).digest('hex');

export function appendAudit(db: Db, e: AuditInput): number {
  const ts = new Date().toISOString();
  const detail = e.detail === undefined ? null : redactSecrets(typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail));
  db.exec('BEGIN IMMEDIATE');
  try {
    const last = db.prepare('SELECT hash FROM audit_events ORDER BY id DESC LIMIT 1').get() as { hash: string } | undefined;
    const prev = last?.hash ?? GENESIS;
    const fields = { ts, actor: e.actor, action: e.action, target_type: e.targetType ?? null, target_id: e.targetId === undefined ? null : String(e.targetId), outcome: e.outcome, detail };
    const hash = auditHash(prev, fields);
    const r = db.prepare('INSERT INTO audit_events (ts, actor, action, target_type, target_id, outcome, detail, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(ts, e.actor, e.action, fields.target_type, fields.target_id, e.outcome, detail, prev, hash);
    db.exec('COMMIT');
    return Number(r.lastInsertRowid);
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

export function verifyAuditChain(db: Db): { ok: boolean; brokenAt?: number; count: number } {
  let prev = GENESIS; let count = 0;
  for (const r of db.prepare('SELECT * FROM audit_events ORDER BY id').all() as Record<string, string | number | null>[]) {
    const fields = { ts: r.ts, actor: r.actor, action: r.action, target_type: r.target_type, target_id: r.target_id, outcome: r.outcome, detail: r.detail };
    if (r.prev_hash !== prev || r.hash !== auditHash(prev, fields)) return { ok: false, brokenAt: Number(r.id), count };
    prev = r.hash as string; count++;
  }
  return { ok: true, count };
}
