/**
 * Backup consistente do banco administrativo, seguro com o servidor em execução (API de backup online do SQLite).
 * Uso: npm run backup            → data/backups/ximport-<data>.db (0400, verificado com integrity_check)
 * Não copia snapshots (imutáveis, endereçados por hash — copiar data/snapshots/ é seguro a qualquer momento).
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { openDb, backupDb } from '../db/index.ts';

const root = path.resolve(import.meta.dirname, '..');
const dbFile = process.env.XIMPORT_DB_FILE ?? path.join(root, 'data', 'ximport.db');
const dir = process.env.XIMPORT_BACKUP_DIR ?? path.join(path.dirname(dbFile), 'backups');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const dest = path.join(dir, `ximport-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
const db = openDb(dbFile);
try {
  const r = await backupDb(db, dest);
  process.stdout.write(`Backup criado: ${r.path}\nTamanho: ${r.bytes} bytes\nSHA-256: ${r.sha256}\n`);
} finally { db.close(); }
