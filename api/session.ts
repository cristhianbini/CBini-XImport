/**
 * Autenticação por conta local (XIMPORT_AUTH=password) — somente node:crypto, sem dependências.
 *
 * Invariantes de segurança:
 *  - Sem senha padrão: o primeiro administrador é criado com um TOKEN DE CONFIGURAÇÃO de uso único (24 h), gravado em
 *    <dataDir>/bootstrap-token (0600) e guardado no banco apenas como SHA-256.
 *  - Senhas com scrypt + sal; comparação em tempo constante; bloqueio após 5 falhas (15 min) além do rate limit por IP.
 *  - Cookie de sessão HttpOnly + SameSite=Strict (+ Secure quando servido por HTTPS); no banco só o SHA-256 do token.
 *  - Sessão: 12 h absolutas, 2 h de inatividade. Troca/redefinição de senha revoga as demais sessões.
 * TOTP (segundo fator) está planejado; não implementado nesta versão.
 */
import crypto from 'node:crypto';
import { writeFileSync, rmSync, chmodSync } from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/index.ts';
import type { Principal } from './auth.ts';

export const SESSION_COOKIE = 'ximport_session';
const ABSOLUTE_MS = 12 * 3600_000;
const IDLE_MS = 2 * 3600_000;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password.normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  // Mesmo sem hash armazenado, executa um scrypt para não revelar por tempo se o usuário existe.
  const parts = (stored ?? 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA').split('$');
  const [alg, N, r, p, salt, key] = parts;
  if (alg !== 'scrypt' || parts.length !== 6) return false;
  const expected = Buffer.from(key, 'base64url');
  const got = crypto.scryptSync(password.normalize('NFKC'), Buffer.from(salt, 'base64url'), expected.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
  return crypto.timingSafeEqual(got, expected) && stored !== null;
}

const COMMON = new Set(['123456789012', 'senha1234567', 'password1234', 'qwertyuiop12', 'administrador', 'adminadmin12', 'cbinixImport1']);
/** Política mínima: ≥ 12 caracteres, não contém o e-mail, não é senha comum, ≥ 3 classes de caracteres. */
export function passwordProblem(pw: string, email: string): string | null {
  if (pw.length < 12) return 'A senha precisa ter pelo menos 12 caracteres.';
  if (pw.length > 256) return 'Senha longa demais.';
  if (COMMON.has(pw.toLowerCase())) return 'Senha muito comum.';
  const local = email.split('@')[0].toLowerCase();
  if (local.length >= 3 && pw.toLowerCase().includes(local)) return 'A senha não pode conter o seu e-mail.';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes < 3) return 'Use ao menos três tipos: minúsculas, maiúsculas, números ou símbolos.';
  return null;
}

// ---- Token de configuração inicial ------------------------------------------

const BOOT_KEY = 'auth.bootstrap_token';

export function adminCount(db: Db): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND password_hash IS NOT NULL AND disabled = 0").get() as { n: number }).n;
}

/**
 * Garante um token de configuração válido enquanto não existir administrador. Retorna o token em claro SOMENTE quando
 * acabou de ser criado (para gravar no arquivo e exibir uma vez); depois disso ele só existe como hash.
 */
export function ensureBootstrapToken(db: Db, dataDir: string): string | null {
  const file = path.join(dataDir, 'bootstrap-token');
  if (adminCount(db) > 0) { rmSync(file, { force: true }); db.prepare("DELETE FROM settings WHERE key = ?").run(BOOT_KEY); return null; }
  const cur = db.prepare('SELECT value FROM settings WHERE scope = ? AND scope_id = ? AND key = ?').get('global', '', BOOT_KEY) as { value: string } | undefined;
  if (cur && Date.parse((JSON.parse(cur.value) as { expiresAt: string }).expiresAt) > Date.now()) return null;
  const token = crypto.randomBytes(24).toString('base64url');
  const value = JSON.stringify({ hash: sha(token), expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString() });
  db.prepare('INSERT INTO settings (scope, scope_id, key, value, updated_by) VALUES (?,?,?,?,?) ON CONFLICT(scope, scope_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .run('global', '', BOOT_KEY, value, 'system');
  writeFileSync(file, `${token}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return token;
}

export function consumeBootstrapToken(db: Db, dataDir: string, token: string): boolean {
  const cur = db.prepare('SELECT value FROM settings WHERE scope = ? AND scope_id = ? AND key = ?').get('global', '', BOOT_KEY) as { value: string } | undefined;
  if (!cur) return false;
  const v = JSON.parse(cur.value) as { hash: string; expiresAt: string };
  const ok = Date.parse(v.expiresAt) > Date.now() && crypto.timingSafeEqual(Buffer.from(sha(token)), Buffer.from(v.hash));
  if (ok) { db.prepare('DELETE FROM settings WHERE key = ?').run(BOOT_KEY); rmSync(path.join(dataDir, 'bootstrap-token'), { force: true }); }
  return ok;
}

// ---- Usuários e sessões -----------------------------------------------------

export interface UserRow { id: number; email: string; name: string | null; role: Principal['role']; password_hash: string | null; must_change_password: number; failed_attempts: number; locked_until: string | null; disabled: number }

export function createUser(db: Db, u: { email: string; name?: string; role: Principal['role']; password: string; mustChange?: boolean }): number {
  return Number(db.prepare('INSERT INTO users (email, name, role, password_hash, must_change_password) VALUES (?,?,?,?,?)')
    .run(u.email.toLowerCase(), u.name ?? null, u.role, hashPassword(u.password), u.mustChange ? 1 : 0).lastInsertRowid);
}

export type LoginResult = { ok: true; token: string; user: UserRow } | { ok: false; reason: 'invalid' | 'locked' | 'disabled' };

export function login(db: Db, email: string, password: string, meta: { ip?: string; ua?: string }): LoginResult {
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) as UserRow | undefined;
  const valid = verifyPassword(password, u?.password_hash ?? null);
  if (!u) return { ok: false, reason: 'invalid' };
  if (u.disabled) return { ok: false, reason: 'disabled' };
  if (u.locked_until && Date.parse(u.locked_until) > Date.now()) return { ok: false, reason: 'locked' };
  if (!valid) {
    const fails = u.failed_attempts + 1;
    db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(fails >= LOCK_AFTER ? 0 : fails, fails >= LOCK_AFTER ? new Date(Date.now() + LOCK_MS).toISOString() : null, u.id);
    return { ok: false, reason: fails >= LOCK_AFTER ? 'locked' : 'invalid' };
  }
  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?').run(now(), u.id);
  return { ok: true, token: newSession(db, u.id, meta), user: u };
}

export function newSession(db: Db, userId: number, meta: { ip?: string; ua?: string }): string {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (id, user_id, expires_at, ip, user_agent) VALUES (?,?,?,?,?)')
    .run(sha(token), userId, new Date(Date.now() + ABSOLUTE_MS).toISOString(), meta.ip ?? null, (meta.ua ?? '').slice(0, 200) || null);
  return token;
}

export function sessionPrincipal(db: Db, token: string | undefined): (Principal & { userId: number; sessionId: string; mustChangePassword: boolean; name: string | null }) | null {
  if (!token || token.length > 100) return null;
  const id = sha(token);
  const r = db.prepare(`SELECT s.id, s.expires_at, s.last_seen_at, u.id AS uid, u.email, u.name, u.role, u.disabled, u.must_change_password
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`).get(id) as Record<string, string | number> | undefined;
  if (!r) return null;
  const t = Date.now();
  if (r.disabled || Date.parse(String(r.expires_at)) < t || Date.parse(String(r.last_seen_at)) + IDLE_MS < t) { db.prepare('DELETE FROM sessions WHERE id = ?').run(id); return null; }
  if (t - Date.parse(String(r.last_seen_at)) > 60_000) db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now(), id);
  return { email: String(r.email), role: r.role as Principal['role'], source: 'local', exp: Date.parse(String(r.expires_at)), userId: Number(r.uid), sessionId: id, mustChangePassword: !!r.must_change_password, name: (r.name as string) ?? null };
}

export function revokeSession(db: Db, token: string | undefined): void { if (token) db.prepare('DELETE FROM sessions WHERE id = ?').run(sha(token)); }
export function revokeOtherSessions(db: Db, userId: number, keepSessionId?: string): number {
  return Number(db.prepare('DELETE FROM sessions WHERE user_id = ? AND id IS NOT ?').run(userId, keepSessionId ?? null).changes);
}
export function setPassword(db: Db, userId: number, password: string, mustChange = false): void {
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(hashPassword(password), mustChange ? 1 : 0, userId);
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { const k = part.slice(0, i).trim(); if (k && !(k in out)) { try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignora */ } } }
  }
  return out;
}

export function sessionCookie(token: string, secure: boolean, maxAgeSec = ABSOLUTE_MS / 1000): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}
