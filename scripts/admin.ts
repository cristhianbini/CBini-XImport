/**
 * Administração local do XImport (requer acesso ao servidor — é o canal de RECUPERAÇÃO administrativa).
 *   node scripts/admin.ts status                 → modo, administradores, sessões ativas
 *   node scripts/admin.ts setup-token            → (re)gera o token de configuração inicial se não houver administrador
 *   node scripts/admin.ts reset-password <email> → senha temporária exibida UMA vez; troca obrigatória no próximo login; revoga sessões
 *   node scripts/admin.ts unlock <email>         → remove bloqueio por tentativas
 *   node scripts/admin.ts verify-backup <arquivo> → integrity_check de um backup
 * Em Docker: docker compose exec ximport node scripts/admin.ts <comando>
 */
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { openDb, migrate, appendAudit } from '../db/index.ts';
import { adminCount, ensureBootstrapToken, setPassword, revokeOtherSessions } from '../api/session.ts';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = process.env.XIMPORT_DATA_DIR ?? path.join(root, 'data');
const dbFile = process.env.XIMPORT_DB_FILE ?? path.join(dataDir, 'ximport.db');
const [cmd, arg] = process.argv.slice(2);
const out = (s: string) => process.stdout.write(`${s}\n`);

if (cmd === 'verify-backup') {
  if (!arg) { out('Informe o arquivo.'); process.exit(2); }
  const b = new DatabaseSync(arg, { readOnly: true });
  const r = b.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
  const projects = (b.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number }).n;
  b.close();
  const ok = r.length === 1 && r[0].integrity_check === 'ok';
  out(`${ok ? 'OK' : 'FALHA'} · integrity_check=${r.map((x) => x.integrity_check).join(',')} · projetos=${projects}`);
  process.exit(ok ? 0 : 1);
}

const db = openDb(dbFile);
migrate(db);
try {
  switch (cmd) {
    case 'status': {
      const admins = db.prepare("SELECT email, last_login_at, locked_until FROM users WHERE role = 'admin' AND password_hash IS NOT NULL").all() as Record<string, string | null>[];
      const sessions = (db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')").get() as { n: number }).n;
      out(`modo configurado: ${process.env.XIMPORT_AUTH ?? '(padrão: local em loopback)'} · administradores: ${admins.length} · sessões ativas: ${sessions}`);
      for (const a of admins) out(`  - ${a.email} · último login: ${a.last_login_at ?? 'nunca'}${a.locked_until ? ` · bloqueado até ${a.locked_until}` : ''}`);
      break;
    }
    case 'setup-token': {
      if (adminCount(db) > 0) { out('Já existe administrador. Use reset-password.'); process.exit(1); }
      db.prepare("DELETE FROM settings WHERE key = 'auth.bootstrap_token'").run();
      ensureBootstrapToken(db, dataDir);
      out(`Novo token de configuração gravado em ${path.join(dataDir, 'bootstrap-token')} (uso único, 24 h).`);
      break;
    }
    case 'reset-password': {
      const u = db.prepare('SELECT id FROM users WHERE email = ?').get(String(arg ?? '').toLowerCase()) as { id: number } | undefined;
      if (!u) { out('Usuário não encontrado.'); process.exit(1); }
      // 18 bytes → 24 caracteres base64url com classes variadas garantidas pelo sufixo.
      const temp = `${crypto.randomBytes(18).toString('base64url')}a9!`;
      setPassword(db, u.id, temp, true);
      const n = revokeOtherSessions(db, u.id);
      appendAudit(db, { actor: 'cli', action: 'auth.password.reset', targetType: 'user', targetId: u.id, outcome: 'ok', detail: { revokedSessions: n } });
      out(`Senha temporária (exibida só agora): ${temp}\nA troca será exigida no próximo login. ${n} sessão(ões) revogada(s).`);
      break;
    }
    case 'unlock': {
      const r = db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE email = ?').run(String(arg ?? '').toLowerCase());
      appendAudit(db, { actor: 'cli', action: 'auth.unlock', targetType: 'user', targetId: String(arg), outcome: r.changes ? 'ok' : 'error' });
      out(r.changes ? 'Desbloqueado.' : 'Usuário não encontrado.');
      break;
    }
    default:
      out('Comandos: status | setup-token | reset-password <email> | unlock <email> | verify-backup <arquivo>');
      process.exit(2);
  }
} finally { db.close(); }
