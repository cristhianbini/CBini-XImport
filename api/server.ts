import { mkdir, rm, stat, chmod, readdir } from 'node:fs/promises';
import { createWriteStream, readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import Fastify, { type FastifyReply } from 'fastify';
import multipart from '@fastify/multipart';
import staticPlugin from '@fastify/static';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { z } from 'zod';

import { openDb, migrate, appendAudit } from '../db/index.ts';
import {
  ensureDefaults, logicalStorageLimit, storageUsedBytes, DEFAULT_LOGICAL_STORAGE_BYTES, recoverInterruptedImports, findDuplicates,
  githubSourceKey, setCurrentSnapshot, replaceAnalysis, updateImport, renameProject, archiveProject, purgeProject,
} from '../db/repo.ts';
import { beginImport, runZipImport, runGithubImport, type PipelineCtx } from '../jobs/pipeline.ts';
import { ImportQueue } from '../jobs/queue.ts';
import { computeStorage, SafeError, redactSecrets, parseGithubUrl, sha256File, verifySnapshot, removeSnapshot } from '../safe/index.ts';
import { renderReport, scanDirectory, scanProject, RULES_VERSION, type SensitiveInput } from '../scan/index.ts';
import type { ServerConfig } from './config.ts';
import { authenticate, requireRole, type Principal } from './auth.ts';
import {
  SESSION_COOKIE, adminCount, consumeBootstrapToken, createUser, ensureBootstrapToken, login, newSession, parseCookies, passwordProblem,
  revokeOtherSessions, revokeSession, sessionCookie, sessionPrincipal, setPassword, verifyPassword,
} from './session.ts';
import { listProjects, projectDetail, loadAnalysis, toScanResult, getImport, listImports, overview, currentSnapshotId } from './views.ts';
import type { HealthData, StorageInfo } from './contract.ts';
import { registerEngineering } from './engineering.ts';
import { registerFreeValue } from './freevalue.ts';
import { registerEvolution } from './evolution.ts';
import { registerAdaptation } from './adaptation.ts';
import { readBuildInfo } from './buildinfo.ts';
import type { EngineProvider } from '../engine/types.ts';

/** Versão única do produto: package.json (evita números divergentes em banner, API e painel). */
export const VERSION: string = (JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version;
export const SERVER_BUILD = readBuildInfo(path.join(import.meta.dirname, '..'));

const Mode = z.enum(['new', 'version']).default('new');
const ImportGithubSchema = z.object({
  url: z.string().min(1).max(300),
  name: z.string().trim().min(1).max(120).optional(),
  mode: Mode,
  projectSlug: z.string().min(1).max(64).optional(),
  allowDuplicate: z.boolean().default(false),
}).strict();
const UploadFieldsSchema = z.object({
  name: z.string().trim().max(120).optional(),
  mode: Mode,
  projectSlug: z.string().max(64).optional(),
  allowDuplicate: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
}).strict();
const CurrentSchema = z.object({ snapshotId: z.number().int().positive() }).strict();
const RenameSchema = z.object({ name: z.string().trim().min(1).max(120) }).strict();
const ConfirmSchema = z.object({ confirm: z.string().min(1).max(64) }).strict();
const LoginSchema = z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(256) }).strict();
const SetupSchema = z.object({ token: z.string().min(10).max(200), email: z.string().trim().email().max(200), name: z.string().trim().min(1).max(120), password: z.string().min(1).max(256) }).strict();
const PasswordSchema = z.object({ current: z.string().min(1).max(256), next: z.string().min(1).max(256) }).strict();

/** Códigos de rejeição por conteúdo inválido (422) — os demais SafeError são 400. */
const UNPROCESSABLE = new Set(['PATH_TRAVERSAL', 'ARCHIVE_UNSUPPORTED', 'LIMIT_TIME', 'PATH_INVALID', 'ENTRY_SYMLINK', 'ENTRY_SPECIAL', 'LIMIT_FILE_SIZE', 'LIMIT_TOTAL_SIZE', 'LIMIT_ENTRIES', 'LIMIT_RATIO', 'QUOTA_EXCEEDED']);

declare module 'fastify' {
  interface FastifyRequest { principal?: Principal & { userId?: number; sessionId?: string; mustChangePassword?: boolean; name?: string | null } }
}

export interface BuildAppOptions {
  /** enabled=true equivale a mode 'cf-access' (compatibilidade). */
  auth?: { enabled?: boolean; audience?: string; team?: string; mode?: 'local' | 'password' | 'cf-access' };
  net?: PipelineCtx['net'];
  rateMax?: number;
  netOffline?: boolean;
  /** Motores de execução de IA (somente testes injetam motor sintético; produção: nenhum até aprovação). */
  engines?: Map<string, EngineProvider>;
  engineExecution?: boolean;
}

export async function buildApp(config: ServerConfig, opts: BuildAppOptions = {}) {
  await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  await mkdir(config.snapshotsDir, { recursive: true, mode: 0o700 });
  await mkdir(config.uploadsDir, { recursive: true, mode: 0o700 });

  const db = openDb(config.dbFile);
  migrate(db);
  ensureDefaults(db, 'bootstrap');

  // Importações interrompidas por reinício viram falhas explícitas; temporários órfãos são descartados.
  const interrupted = recoverInterruptedImports(db);
  if (interrupted.length) appendAudit(db, { actor: 'system', action: 'import.interrupted', targetType: 'import', outcome: 'error', detail: { importIds: interrupted } });
  for (const dir of [path.join(config.dataDir, 'tmp'), config.uploadsDir]) {
    for (const n of await readdir(dir).catch(() => [] as string[])) if (/^(import-|download-|upload-)/.test(n)) await rm(path.join(dir, n), { recursive: true, force: true }).catch(() => {});
  }

  const authMode = opts.auth?.mode ?? (opts.auth?.enabled ? 'cf-access' : config.authMode);
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(config.host);
  // Nunca expor um painel sem autenticação real: modo local só é aceito escutando em loopback.
  if (authMode === 'local' && !loopback) throw new Error(`XIMPORT_AUTH=local exige XIMPORT_HOST em loopback (atual: ${config.host}). Use XIMPORT_AUTH=password.`);
  if (authMode === 'password' && ensureBootstrapToken(db, config.dataDir)) {
    process.stdout.write(`\n>>> Nenhum administrador configurado. Token de configuração inicial (uso único, 24 h) gravado em ${path.join(config.dataDir, 'bootstrap-token')}\n\n`);
  }

  const queue = new ImportQueue(config.maxConcurrentImports);
  const reanalyzing = new Set<number>();

  const app = Fastify({ logger: { level: process.env.XIMPORT_LOG ?? 'info' }, bodyLimit: config.bodyLimit, trustProxy: false });

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'"],
        connectSrc: ["'self'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"], objectSrc: ["'none'"], frameSrc: ["'none'"], manifestSrc: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: false, // loopback; TLS é responsabilidade do proxy/túnel externo
    hidePoweredBy: true,
  });

  // Sem lista de exceção por cabeçalho: na 0.2.x qualquer cliente podia enviar `x-import-internal: 1` e escapar do limite.
  await app.register(rateLimit, {
    max: opts.rateMax ?? Number(process.env.XIMPORT_RATE_MAX ?? 300),
    timeWindow: '1 minute',
    errorResponseBuilder: () => ({ statusCode: 429, code: 'RATE_LIMITED', message: 'Muitas requisições. Aguarde alguns segundos.' }),
  });

  await app.register(multipart, { limits: { fileSize: config.maxUploadBytes, files: 1, fields: 8, headerPairs: 50 } });

  await app.register(staticPlugin, { root: path.resolve(config.appDir), prefix: '/', wildcard: false, maxAge: '1h', etag: true, decorateReply: true });
  // Painel privado: impede indexação mesmo se alguém expuser o endereço por engano.
  app.addHook('onSend', async (_req, reply) => { reply.header('X-Robots-Tag', 'noindex, nofollow'); });

  app.setNotFoundHandler(async (req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api/') && (req.headers['accept'] ?? '').includes('text/html')) return reply.sendFile('index.html');
    return reply.code(404).send({ code: 'NOT_FOUND', message: 'Não encontrado' });
  });

  // Anti DNS rebinding: só aceita Host conhecido (loopback por padrão; nomes públicos via XIMPORT_ALLOWED_HOSTS).
  const allowedHosts = new Set(['127.0.0.1', 'localhost', '[::1]', ...(process.env.XIMPORT_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)]);
  app.addHook('onRequest', async (req, reply) => {
    const host = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
    if (!allowedHosts.has(host)) return reply.code(421).send({ code: 'HOST_NOT_ALLOWED', message: 'Host não permitido.' });
    // Anti-CSRF: loopback NÃO protege contra páginas maliciosas abertas no navegador do operador.
    // Mutações exigem cabeçalho próprio (força preflight CORS, que o servidor não autoriza) e recusam Sec-Fetch-Site cross-site.
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const site = req.headers['sec-fetch-site'];
      if (req.headers['x-ximport-request'] !== '1' || (site && site !== 'same-origin' && site !== 'none')) return reply.code(403).send({ code: 'CSRF', message: 'Requisição recusada (origem não confiável).' });
    }
  });

  const AUTH_OPEN = new Set(['/api/auth/state', '/api/auth/login', '/api/auth/setup', '/api/auth/logout', '/api/auth/password', '/api/health']);
  app.addHook('onRequest', async (req, reply) => {
    if (authMode === 'password') {
      const p = sessionPrincipal(db, parseCookies(req.headers.cookie)[SESSION_COOKIE]);
      req.principal = p ?? undefined;
      // Senha temporária (redefinida pelo administrador do servidor): só as rotas de autenticação funcionam até a troca.
      const route = req.url.split('?')[0];
      if (!p && route.startsWith('/api/') && !AUTH_OPEN.has(route)) return reply.code(401).send({ code: 'UNAUTHENTICATED', message: 'Entre com seu usuário para continuar.' });
      if (p?.mustChangePassword && route.startsWith('/api/') && !AUTH_OPEN.has(route)) return reply.code(403).send({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Defina uma nova senha para continuar.' });
      return;
    }
    const principal = await authenticate(req as unknown as { headers: Record<string, string | undefined> }, { enabled: authMode === 'cf-access', audience: opts.auth?.audience ?? config.cfAccess.audience, team: opts.auth?.team ?? config.cfAccess.team });
    req.principal = principal ?? undefined;
  });

  const ctxFor = (actor: string): PipelineCtx => ({ db, dataDir: config.dataDir, actor, limits: config.importLimits, net: opts.net, storageReserveBytes: config.storageReserveBytes });
  const actorOf = (p?: Principal) => p?.email ?? 'system';
  const deny = (reply: FastifyReply) => reply.code(403).send({ code: 'FORBIDDEN', message: 'Seu papel não permite esta operação.' });
  const req500 = (e: unknown) => app.log.error({ err: redactSecrets(e instanceof Error ? e.message : String(e)) }, 'falha interna');
  const safeFail = (reply: FastifyReply, e: unknown) => {
    if (e instanceof SafeError) return reply.code(UNPROCESSABLE.has(e.code) ? 422 : 400).send({ code: e.code, message: redactSecrets(e.message) });
    req500(e);
    return reply.code(500).send({ code: 'INTERNAL', message: 'Falha interna. Consulte o log do servidor.' });
  };
  const storageNow = async (): Promise<StorageInfo> => computeStorage(config.dataDir, logicalStorageLimit(db), storageUsedBytes(db), config.storageReserveBytes);
  const projectBySlug = (slug: string) => db.prepare('SELECT id, slug, name, source_key, archived_at FROM projects WHERE slug = ?').get(slug) as { id: number; slug: string; name: string; source_key: string | null; archived_at: string | null } | undefined;

  // ---- Estado ------------------------------------------------------

  app.get('/api/health', async (req): Promise<HealthData | { ok: true; version: string }> => {
    // Sem sessão: só o mínimo para health check externo (instalador, doctor, monitoramento).
    if (!req.principal) return { ok: true, version: VERSION };
    return {
      ok: true, version: VERSION, rulesVersion: RULES_VERSION, uptimeMs: Math.round(process.uptime() * 1000),
      storage: await storageNow(), usingCloudflareAccess: authMode === 'cf-access', netOffline: !!opts.netOffline, authMode,
      build: buildStatus(),
    };
  });

  /** Commit do servidor × commit do painel servido: detecta bundle desatualizado (causa comum de "preview antigo"). */
  function buildStatus(): HealthData['build'] {
    let ui: { version?: string; commit?: string | null; builtAt?: string } | null = null;
    try { ui = JSON.parse(readFileSync(path.join(path.resolve(config.appDir), 'build-info.json'), 'utf8')); } catch { ui = null; }
    const uiMatches = ui && SERVER_BUILD.commit && ui.commit ? ui.commit === SERVER_BUILD.commit && ui.version === VERSION : ui ? ui.version === VERSION : null;
    return { server: { version: VERSION, ...SERVER_BUILD }, ui: ui ? { version: ui.version ?? null, commit: ui.commit ?? null, builtAt: ui.builtAt ?? null } : null, uiMatches };
  }

  // ---- Autenticação (XIMPORT_AUTH=password) -------------------------------------
  const secure = config.cookieSecure;
  const ipOf = (req: { ip: string }) => req.ip;
  app.get('/api/auth/state', async (req) => ({
    mode: authMode, needsSetup: authMode === 'password' && adminCount(db) === 0,
    user: req.principal ? { email: req.principal.email, name: req.principal.name ?? null, role: req.principal.role, mustChangePassword: !!req.principal.mustChangePassword } : null,
  }));
  const loginLimit = { config: { rateLimit: { max: Number(process.env.XIMPORT_LOGIN_RATE_MAX ?? 10), timeWindow: '1 minute' } } };
  app.post('/api/auth/login', loginLimit, async (req, reply) => {
    if (authMode !== 'password') return reply.code(400).send({ code: 'AUTH_MODE', message: 'Login local desativado neste modo.' });
    const b = LoginSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Informe e-mail e senha.' });
    const r = login(db, b.data.email, b.data.password, { ip: ipOf(req), ua: req.headers['user-agent'] });
    appendAudit(db, { actor: b.data.email.toLowerCase(), action: r.ok ? 'auth.login' : 'auth.login.failed', targetType: 'session', outcome: r.ok ? 'ok' : 'denied', detail: r.ok ? { ip: ipOf(req) } : { reason: r.reason, ip: ipOf(req) } });
    if (!r.ok) return reply.code(r.reason === 'locked' ? 423 : 401).send({ code: r.reason === 'locked' ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS', message: r.reason === 'locked' ? 'Muitas tentativas. Conta bloqueada por 15 minutos.' : 'E-mail ou senha incorretos.' });
    reply.header('Set-Cookie', sessionCookie(r.token, secure));
    return { ok: true, mustChangePassword: !!r.user.must_change_password };
  });
  app.post('/api/auth/logout', async (req, reply) => {
    revokeSession(db, parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    if (req.principal) appendAudit(db, { actor: req.principal.email, action: 'auth.logout', targetType: 'session', outcome: 'ok' });
    reply.header('Set-Cookie', sessionCookie('', secure, 0));
    return { ok: true };
  });
  app.post('/api/auth/setup', loginLimit, async (req, reply) => {
    if (authMode !== 'password' || adminCount(db) > 0) return reply.code(409).send({ code: 'SETUP_DONE', message: 'O administrador já foi configurado.' });
    const b = SetupSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Preencha token, nome, e-mail e senha.' });
    const problem = passwordProblem(b.data.password, b.data.email);
    if (problem) return reply.code(400).send({ code: 'WEAK_PASSWORD', message: problem });
    if (!consumeBootstrapToken(db, config.dataDir, b.data.token)) {
      appendAudit(db, { actor: 'anonymous', action: 'auth.setup.failed', targetType: 'session', outcome: 'denied', detail: { ip: ipOf(req) } });
      return reply.code(403).send({ code: 'INVALID_TOKEN', message: 'Token de configuração inválido ou expirado.' });
    }
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(b.data.email.toLowerCase()) as { id: number } | undefined;
    const id = existing ? (db.prepare("UPDATE users SET role = 'admin', name = ?, disabled = 0 WHERE id = ?").run(b.data.name, existing.id), setPassword(db, existing.id, b.data.password), existing.id)
      : createUser(db, { email: b.data.email, name: b.data.name, role: 'admin', password: b.data.password });
    appendAudit(db, { actor: b.data.email.toLowerCase(), action: 'auth.setup', targetType: 'user', targetId: id, outcome: 'ok' });
    reply.header('Set-Cookie', sessionCookie(newSession(db, id, { ip: ipOf(req), ua: req.headers['user-agent'] }), secure));
    return { ok: true };
  });
  app.post('/api/auth/password', async (req, reply) => {
    const p = req.principal;
    if (authMode !== 'password' || !p?.userId) return reply.code(401).send({ code: 'UNAUTHENTICATED', message: 'Entre novamente.' });
    const b = PasswordSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Informe a senha atual e a nova.' });
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(p.userId) as { password_hash: string };
    if (!verifyPassword(b.data.current, row.password_hash)) return reply.code(403).send({ code: 'INVALID_CREDENTIALS', message: 'Senha atual incorreta.' });
    const problem = passwordProblem(b.data.next, p.email) ?? (b.data.next === b.data.current ? 'A nova senha deve ser diferente da atual.' : null);
    if (problem) return reply.code(400).send({ code: 'WEAK_PASSWORD', message: problem });
    setPassword(db, p.userId, b.data.next);
    const revoked = revokeOtherSessions(db, p.userId, p.sessionId);
    appendAudit(db, { actor: p.email, action: 'auth.password.changed', targetType: 'user', targetId: p.userId, outcome: 'ok', detail: { revokedSessions: revoked } });
    return { ok: true, revokedSessions: revoked };
  });
  app.post('/api/auth/sessions/revoke-others', async (req, reply) => {
    const p = req.principal;
    if (authMode !== 'password' || !p?.userId) return reply.code(401).send({ code: 'UNAUTHENTICATED', message: 'Entre novamente.' });
    const n = revokeOtherSessions(db, p.userId, p.sessionId);
    appendAudit(db, { actor: p.email, action: 'auth.sessions.revoked', targetType: 'user', targetId: p.userId, outcome: 'ok', detail: { n } });
    return { ok: true, revoked: n };
  });
  app.get('/api/me', async (req) => ({ principal: req.principal ?? null }));
  app.get('/api/overview', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    return overview(db, VERSION, await storageNow());
  });

  // ---- Importações -------------------------------------------------

  /** Registra uma tentativa rejeitada antes da fila (ex.: URL fora da allowlist) para que conste no histórico e na auditoria. */
  const rejectEarly = (actor: string, kind: 'github' | 'zip', ref: string | undefined, name: string | undefined, e: SafeError) => {
    const id = beginImport(ctxFor(actor), { kind, ref, name });
    updateImport(db, id, { state: 'rejected', failure_code: e.code, failure_message: redactSecrets(e.message), finished: true });
    appendAudit(db, { actor, action: 'import.rejected', targetType: 'import', targetId: id, outcome: 'rejected', detail: { code: e.code } });
    return id;
  };

  const resolveTarget = (mode: 'new' | 'version', slug?: string): { ok: true; id?: number } | { ok: false; code: string; message: string } => {
    if (mode === 'new') return { ok: true };
    if (!slug) return { ok: false, code: 'BAD_REQUEST', message: 'Informe o projeto que receberá a nova versão.' };
    const p = projectBySlug(slug);
    if (p?.archived_at) return { ok: false, code: 'PROJECT_ARCHIVED', message: 'O projeto de destino está na lixeira. Restaure-o antes.' };
    return p ? { ok: true, id: p.id } : { ok: false, code: 'PROJECT_NOT_FOUND', message: 'Projeto de destino não encontrado.' };
  };

  app.get('/api/imports', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const q = req.query as { limit?: string };
    return { imports: listImports(db, { limit: Number(q.limit ?? 30) || 30 }) };
  });

  app.get('/api/imports/duplicates', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const q = req.query as { url?: string; archiveSha256?: string };
    let sourceKey: string | undefined;
    if (q.url) { try { const g = parseGithubUrl(String(q.url)); sourceKey = githubSourceKey(g.owner, g.repo); } catch (e) { return safeFail(reply, e); } }
    const sha = q.archiveSha256 && /^[a-f0-9]{64}$/.test(q.archiveSha256) ? q.archiveSha256 : undefined;
    if (!sourceKey && !sha) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Informe url ou archiveSha256.' });
    return { candidates: findDuplicates(db, { sourceKey, archiveSha256: sha }) };
  });

  app.get<{ Params: { id: string } }>('/api/imports/:id', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const id = Number(req.params.id);
    const item = Number.isInteger(id) && id > 0 ? getImport(db, id) : null;
    return item ?? reply.code(404).send({ code: 'NOT_FOUND', message: 'Importação não encontrada.' });
  });

  app.post('/api/imports/github', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return deny(reply);
    if (!req.headers['content-type']?.includes('application/json')) return reply.code(415).send({ code: 'UNSUPPORTED', message: 'Use Content-Type: application/json' });
    const parsed = ImportGithubSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Dados inválidos.', issues: parsed.error.issues });
    const b = parsed.data; const actor = actorOf(req.principal);
    let g: ReturnType<typeof parseGithubUrl>;
    try { g = parseGithubUrl(b.url); } catch (e) {
      if (e instanceof SafeError) rejectEarly(actor, 'github', b.url.slice(0, 300), b.name, e);
      return safeFail(reply, e);
    }
    const target = resolveTarget(b.mode, b.projectSlug);
    if (!target.ok) return reply.code(target.code === 'PROJECT_NOT_FOUND' ? 404 : 400).send({ code: target.code, message: target.message });
    const key = githubSourceKey(g.owner, g.repo);
    const running = queue.inFlight(key);
    if (running) return reply.code(409).send({ code: 'IMPORT_IN_PROGRESS', message: 'Este repositório já está sendo importado.', importId: running });
    if (b.mode === 'new' && !b.allowDuplicate) {
      const candidates = findDuplicates(db, { sourceKey: key });
      if (candidates.length) return reply.code(409).send({ code: 'DUPLICATE', message: 'Este repositório já foi importado.', candidates });
    }
    const name = b.name ?? g.repo;
    const ctx = ctxFor(actor);
    const importId = beginImport(ctx, { kind: 'github', ref: b.url.slice(0, 300), name, mode: b.mode, targetProjectId: target.id });
    queue.enqueue(key, importId, () => runGithubImport(ctx, importId, { url: b.url, name, mode: b.mode, targetProjectId: target.id }));
    return reply.code(202).send({ importId, state: 'queued' });
  });

  app.post('/api/imports/upload', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return deny(reply);
    const actor = actorOf(req.principal);
    const fields: Record<string, string> = {};
    let tmpPath = ''; let filename = '';
    const cleanup = async () => { if (tmpPath) await rm(tmpPath, { force: true }); tmpPath = ''; };
    try {
      // Itera TODAS as partes: campos podem vir antes ou depois do arquivo.
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          if (tmpPath) { part.file.resume(); continue; }
          filename = (part.filename ?? 'importacao.zip').slice(0, 200);
          tmpPath = path.join(config.uploadsDir, `upload-${crypto.randomUUID()}.zip`);
          await pipeline(part.file as Readable, createWriteStream(tmpPath, { flags: 'wx', mode: 0o600 }));
          if ((part.file as Readable & { truncated?: boolean }).truncated) { await cleanup(); return reply.code(413).send({ code: 'LIMIT_ARCHIVE_SIZE', message: 'Arquivo excede o limite de upload.' }); }
        } else if (typeof part.value === 'string') fields[part.fieldname] = part.value.slice(0, 300);
      }
      if (!tmpPath) return reply.code(400).send({ code: 'NO_FILE', message: 'Nenhum arquivo enviado.' });
      await chmod(tmpPath, 0o600);
      const size = (await stat(tmpPath)).size;
      if (size > config.maxUploadBytes) { await cleanup(); return reply.code(413).send({ code: 'LIMIT_ARCHIVE_SIZE', message: 'Arquivo excede o limite de upload.' }); }

      const parsed = UploadFieldsSchema.safeParse(fields);
      if (!parsed.success) { await cleanup(); return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Campos inválidos.', issues: parsed.error.issues }); }
      const f = parsed.data;
      const target = resolveTarget(f.mode, f.projectSlug);
      if (!target.ok) { await cleanup(); return reply.code(target.code === 'PROJECT_NOT_FOUND' ? 404 : 400).send({ code: target.code, message: target.message }); }

      const sha = await sha256File(tmpPath);
      const key = `zip:${sha}`;
      const running = queue.inFlight(key);
      if (running) { await cleanup(); return reply.code(409).send({ code: 'IMPORT_IN_PROGRESS', message: 'Este arquivo já está sendo importado.', importId: running }); }
      if (f.mode === 'new' && !f.allowDuplicate) {
        const candidates = findDuplicates(db, { archiveSha256: sha });
        if (candidates.length) { await cleanup(); return reply.code(409).send({ code: 'DUPLICATE', message: 'Este arquivo já foi importado.', candidates }); }
      }
      const name = f.name || filename.replace(/\.zip$/i, '') || 'importacao';
      const ctx = ctxFor(actor);
      const importId = beginImport(ctx, { kind: 'zip', ref: filename, name, mode: f.mode, targetProjectId: target.id });
      const zipPath = tmpPath; tmpPath = ''; // a partir daqui o job é dono do arquivo temporário
      queue.enqueue(key, importId, async () => {
        try { await runZipImport(ctx, importId, { zipPath, name, originalName: filename, mode: f.mode, targetProjectId: target.id }); } finally { await rm(zipPath, { force: true }); }
      });
      return reply.code(202).send({ importId, state: 'queued' });
    } catch (e) {
      await cleanup();
      const err = e as { code?: string };
      if (err?.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ code: 'LIMIT_ARCHIVE_SIZE', message: 'Arquivo excede o limite de upload.' });
      if (err?.code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') return reply.code(415).send({ code: 'UNSUPPORTED', message: 'Envie multipart/form-data.' });
      return safeFail(reply, e);
    }
  });

  // ---- Projetos ----------------------------------------------------

  app.get('/api/projects', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const q = req.query as { limit?: string; archived?: string };
    const limit = Math.min(500, Math.max(1, Number(q.limit ?? 100) || 100));
    return { projects: listProjects(db, limit, q.archived === '1') };
  });

  /** Renomear (só o nome de exibição; o slug é estável para não quebrar links e auditoria). */
  app.patch<{ Params: { slug: string } }>('/api/projects/:slug', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return deny(reply);
    const p = projectBySlug(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const b = RenameSchema.safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Nome inválido (1 a 120 caracteres).' });
    renameProject(db, p.id, b.data.name);
    appendAudit(db, { actor: actorOf(req.principal), action: 'project.renamed', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { from: p.name, to: b.data.name } });
    return { ok: true };
  });

  /** Exclusão em duas etapas: (1) lixeira, recuperável; (2) exclusão definitiva, só admin, digitando o identificador. */
  const confirmOk = (req: { body: unknown }, slug: string) => { const b = ConfirmSchema.safeParse(req.body ?? {}); return b.success && b.data.confirm === slug; };
  app.delete<{ Params: { slug: string } }>('/api/projects/:slug', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return deny(reply);
    const p = projectBySlug(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    if (!confirmOk(req, p.slug)) return reply.code(400).send({ code: 'CONFIRMATION_REQUIRED', message: `Digite "${p.slug}" para confirmar.` });
    archiveProject(db, p.id, true);
    appendAudit(db, { actor: actorOf(req.principal), action: 'project.archived', targetType: 'project', targetId: p.id, outcome: 'ok' });
    return { ok: true, archived: true };
  });
  app.post<{ Params: { slug: string } }>('/api/projects/:slug/restore', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return deny(reply);
    const p = projectBySlug(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    archiveProject(db, p.id, false);
    appendAudit(db, { actor: actorOf(req.principal), action: 'project.restored', targetType: 'project', targetId: p.id, outcome: 'ok' });
    return { ok: true };
  });
  app.post<{ Params: { slug: string } }>('/api/projects/:slug/purge', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'admin')) return deny(reply);
    const p = projectBySlug(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    if (!p.archived_at) return reply.code(409).send({ code: 'NOT_ARCHIVED', message: 'Mova o projeto para a lixeira antes da exclusão definitiva.' });
    if (!confirmOk(req, p.slug)) return reply.code(400).send({ code: 'CONFIRMATION_REQUIRED', message: `Digite "${p.slug}" para confirmar.` });
    const r = purgeProject(db, p.id);
    let reclaimed = 0; const removed: string[] = [];
    for (const o of r.orphanDirs) {
      // Só apaga diretórios dentro de snapshotsDir cujo nome é o próprio hash (defesa contra caminho adulterado no banco).
      const dir = path.resolve(o.path);
      if (path.dirname(dir) !== path.resolve(config.snapshotsDir) || path.basename(dir) !== o.hash) continue;
      await removeSnapshot(dir).then(() => { reclaimed += o.bytes; removed.push(o.hash); }).catch(() => {});
    }
    appendAudit(db, { actor: actorOf(req.principal), action: 'project.purged', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { slug: p.slug, versions: r.versions, removedSnapshots: removed, reclaimedBytes: reclaimed } });
    return { ok: true, versions: r.versions, removedSnapshots: removed.length, reclaimedBytes: reclaimed };
  });

  const snapshotParam = (q: unknown): number | undefined => {
    const v = Number((q as { snapshot?: string }).snapshot);
    return Number.isInteger(v) && v > 0 ? v : undefined;
  };

  app.get<{ Params: { slug: string } }>('/api/projects/:slug', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const sid = snapshotParam(req.query);
    const d = projectDetail(db, req.params.slug, sid);
    if (!d) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    if (sid && !d.current) return reply.code(404).send({ code: 'SNAPSHOT_NOT_FOUND', message: 'Versão não pertence a este projeto.' });
    return d;
  });

  app.get<{ Params: { slug: string } }>('/api/projects/:slug/report.md', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const p = projectBySlug(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const sid = snapshotParam(req.query) ?? currentSnapshotId(db, p.id);
    const a = sid ? loadAnalysis(db, p.id, sid) : null;
    const scan = a ? toScanResult(a) : null;
    if (!a || !scan) return reply.code(409).send({ code: 'NO_DIAGNOSTIC', message: 'Projeto sem diagnóstico.' });
    const src = db.prepare('SELECT source_type, source_ref FROM projects WHERE id = ?').get(p.id) as { source_type: string; source_ref: string | null };
    const q = req.query as { download?: string; view?: string };
    // view=1 → text/plain para leitura direta no navegador (text/markdown costuma virar download).
    reply.type(q.view === '1' ? 'text/plain; charset=utf-8' : 'text/markdown; charset=utf-8');
    if (q.download === '1') reply.header('Content-Disposition', `attachment; filename="${p.slug}-v${a.snapshot.id}.md"`);
    return renderReport(scan, { projectName: p.name, snapshotHash: a.snapshot.contentHash, snapshotCreatedAt: a.snapshot.createdAt, source: `${src.source_type}${src.source_ref ? ` · ${src.source_ref}` : ''}`, generatedAt: new Date().toISOString() });
  });

  /** Torna vigente uma versão anterior (rollback) ou posterior. Não apaga nada. */
  app.post<{ Params: { slug: string } }>('/api/projects/:slug/current', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return deny(reply);
    const p = projectBySlug(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const parsed = CurrentSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'snapshotId inválido.' });
    const before = currentSnapshotId(db, p.id);
    if (!setCurrentSnapshot(db, p.id, parsed.data.snapshotId)) return reply.code(404).send({ code: 'SNAPSHOT_NOT_FOUND', message: 'Versão não pertence a este projeto.' });
    appendAudit(db, { actor: actorOf(req.principal), action: 'project.version.select', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { from: before, to: parsed.data.snapshotId } });
    return { ok: true, currentSnapshotId: parsed.data.snapshotId };
  });

  /** Reanálise estática da versão vigente com as regras atuais. O snapshot é verificado antes e nunca modificado. */
  app.post<{ Params: { slug: string } }>('/api/projects/:slug/reanalyze', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'operator')) return deny(reply);
    const p = projectBySlug(req.params.slug);
    if (!p) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Projeto não encontrado.' });
    const sid = currentSnapshotId(db, p.id);
    const snap = sid ? db.prepare('SELECT id, path FROM snapshots WHERE id = ? AND project_id = ?').get(sid, p.id) as { id: number; path: string } | undefined : undefined;
    if (!snap) return reply.code(409).send({ code: 'NO_SNAPSHOT', message: 'Projeto sem versão importada.' });
    if (reanalyzing.has(p.id)) return reply.code(409).send({ code: 'IN_PROGRESS', message: 'Reanálise já em andamento.' });
    reanalyzing.add(p.id);
    const actor = actorOf(req.principal);
    try {
      const t0 = Date.now();
      await verifySnapshot(snap.path);
      // .env e chaves nunca entram no snapshot: os NOMES registrados na análise anterior são reaproveitados.
      const sensitive: SensitiveInput[] = [];
      const byFile = new Map<string, SensitiveInput>();
      for (const e of db.prepare("SELECT name, locations, dotenv_has_value FROM env_refs WHERE snapshot_id = ? AND sources LIKE '%dotenv%'").all(snap.id) as { name: string; locations: string; dotenv_has_value: number }[]) {
        for (const loc of JSON.parse(e.locations) as { file: string; line?: number }[]) {
          if (loc.line !== undefined) continue;
          const s = byFile.get(loc.file) ?? { path: loc.file, kind: 'env' as const, names: [], withValue: [] };
          if (!s.names!.includes(e.name)) s.names!.push(e.name);
          if (e.dotenv_has_value) s.withValue!.push(e.name);
          byFile.set(loc.file, s);
        }
      }
      sensitive.push(...byFile.values());
      for (const k of db.prepare("SELECT DISTINCT file FROM findings WHERE snapshot_id = ? AND code = 'secret.key_file' AND file IS NOT NULL").all(snap.id) as { file: string }[]) sensitive.push({ path: k.file, kind: 'key' });
      const scan = await scanProject(await scanDirectory(path.join(snap.path, 'tree')), { sensitive });
      replaceAnalysis(db, snap.id, scan);
      appendAudit(db, { actor, action: 'project.reanalyzed', targetType: 'project', targetId: p.id, outcome: 'ok', detail: { snapshotId: snap.id, rulesVersion: scan.rulesVersion, durationMs: Date.now() - t0 } });
      return { ok: true, rulesVersion: scan.rulesVersion, durationMs: Date.now() - t0 };
    } catch (e) {
      appendAudit(db, { actor, action: 'project.reanalyze.failed', targetType: 'project', targetId: p.id, outcome: 'error', detail: { code: e instanceof SafeError ? e.code : 'INTERNAL' } });
      return safeFail(reply, e);
    } finally { reanalyzing.delete(p.id); }
  });

  registerEngineering(app, { db, actorOf, engines: opts.engines, executionEnabled: opts.engineExecution });
  registerFreeValue(app, { db, version: VERSION, actorOf });
  registerEvolution(app, { db, actorOf });
  registerAdaptation(app, { db, actorOf, dataDir: config.dataDir });

  // ---- Administração ----------------------------------------------

  app.get('/api/audit', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const limit = Math.min(500, Math.max(1, Number((req.query as { limit?: string }).limit ?? 50) || 50));
    return { events: db.prepare('SELECT id, ts, actor, action, target_type, target_id, outcome FROM audit_events ORDER BY id DESC LIMIT ?').all(limit) };
  });

  app.get('/api/storage', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    return { usedBytes: storageUsedBytes(db), logicalLimitBytes: logicalStorageLimit(db), logicalDefaultBytes: DEFAULT_LOGICAL_STORAGE_BYTES, storage: await storageNow(), queue: queue.size };
  });

  app.get('/api/settings', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return deny(reply);
    const rows = db.prepare('SELECT scope, scope_id, key, value, updated_by, updated_at FROM settings ORDER BY scope, scope_id, key').all() as Record<string, string>[];
    const out: Record<string, unknown>[] = [];
    for (const r of rows) {
      if (/key|secret|password|token/i.test(r.key)) continue;
      try { out.push({ ...r, value: JSON.parse(r.value) }); } catch { out.push({ ...r, value: '<ilegível>' }); }
    }
    return { settings: out, limits: config.importLimits, maxUploadBytes: config.maxUploadBytes, maxConcurrentImports: config.maxConcurrentImports };
  });

  return {
    app, db, queue,
    close: async () => { await app.close(); await queue.drain(); db.close(); },
  };
}

export async function run(config: ServerConfig, opts: BuildAppOptions = {}): Promise<{ close: () => Promise<void>; url: string }> {
  const { app, close } = await buildApp(config, opts);
  await app.listen({ host: config.host, port: config.port });
  return { close, url: `http://${config.host}:${config.port}` };
}
