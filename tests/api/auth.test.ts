import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { buildApp, type BuildAppOptions } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import { hashPassword, verifyPassword, passwordProblem } from '../../api/session.ts';
import type { ImportItem, ProjectListItem } from '../../api/contract.ts';
import { buildZip } from '../helpers/zipbuilder.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
let n = 0;
const STRONG = 'Correto-Cavalo-9-Bateria';

async function newApp(opts: BuildAppOptions = {}, extra: Partial<ReturnType<typeof loadConfig>> = {}) {
  const dataDir = path.join(work, `a${++n}`);
  const base = loadConfig({ host: '127.0.0.1', port: 0, storageReserveBytes: 0, dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 'snapshots'), uploadsDir: path.join(dataDir, 'uploads'), appDir: path.join(dataDir, 'app'), ...extra });
  await mkdir(base.appDir, { recursive: true }); await writeFile(path.join(base.appDir, 'index.html'), '<!doctype html>');
  return { ...(await buildApp(base, opts)), base, dataDir };
}
type App = Awaited<ReturnType<typeof buildApp>>['app'];

function client(app: App) {
  let cookie = '';
  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.inject({ method, url, payload: body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body),
      headers: { ...(method !== 'GET' ? { 'x-ximport-request': '1' } : {}), ...(body !== undefined && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers } });
    const sc = res.headers['set-cookie'];
    if (sc) cookie = String(Array.isArray(sc) ? sc[0] : sc).split(';')[0];
    let json: Record<string, unknown> = {};
    try { json = JSON.parse(res.payload); } catch { /* texto */ }
    return { status: res.statusCode, json, headers: res.headers };
  };
  return { call, get cookie() { return cookie; }, set cookie(v: string) { cookie = v; } };
}

test('senha: scrypt com sal, verificação em tempo constante e política mínima', () => {
  const h = hashPassword(STRONG);
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(h, hashPassword(STRONG), 'sal aleatório');
  assert.ok(verifyPassword(STRONG, h)); assert.ok(!verifyPassword('errada', h)); assert.ok(!verifyPassword(STRONG, null));
  assert.ok(passwordProblem('curta', 'a@b.c')); assert.ok(passwordProblem('aaaaaaaaaaaaaaaa', 'a@b.c'));
  assert.ok(passwordProblem('Operador-2026-xyz', 'operador@cbini.com.br'), 'não pode conter o e-mail');
  assert.equal(passwordProblem(STRONG, 'admin@cbini.com.br'), null);
});

test('modo password: sem senha padrão; configuração inicial exige token de uso único do arquivo', async () => {
  const { app, close, dataDir } = await newApp({ auth: { mode: 'password' } });
  try {
    const c = client(app);
    const st = (await c.call('GET', '/api/auth/state')).json;
    assert.equal(st.needsSetup, true); assert.equal(st.user, null);
    assert.equal((await c.call('GET', '/api/projects')).status, 401, 'painel fechado sem sessão');
    assert.deepEqual(Object.keys((await c.call('GET', '/api/health')).json).sort(), ['ok', 'version'], 'health mínimo sem sessão');
    const file = path.join(dataDir, 'bootstrap-token');
    assert.equal(((await stat(file)).mode & 0o777).toString(8), '600');
    const token = (await readFile(file, 'utf8')).trim();
    assert.equal((await c.call('POST', '/api/auth/setup', { token: 'x'.repeat(30), email: 'admin@cbini.com.br', name: 'Admin', password: STRONG })).status, 403);
    assert.equal((await c.call('POST', '/api/auth/setup', { token, email: 'admin@cbini.com.br', name: 'Admin', password: 'fraca' })).json.code, 'WEAK_PASSWORD');
    const ok = await c.call('POST', '/api/auth/setup', { token, email: 'admin@cbini.com.br', name: 'Admin', password: STRONG });
    assert.equal(ok.status, 200);
    assert.match(String(ok.headers['set-cookie']), /HttpOnly; SameSite=Strict/);
    assert.ok(!(await readdir(dataDir)).includes('bootstrap-token'), 'token apagado após uso');
    assert.equal((await c.call('GET', '/api/projects')).status, 200);
    assert.equal((await client(app).call('POST', '/api/auth/setup', { token, email: 'x@y.com', name: 'X', password: STRONG })).status, 409, 'token não reutilizável');
  } finally { await close(); }
});

test('login: credenciais erradas, bloqueio após 5 falhas, logout revoga, cookie roubado do banco não serve', async () => {
  const { app, db, close, dataDir } = await newApp({ auth: { mode: 'password' } });
  try {
    const token = (await readFile(path.join(dataDir, 'bootstrap-token'), 'utf8')).trim();
    await client(app).call('POST', '/api/auth/setup', { token, email: 'admin@cbini.com.br', name: 'A', password: STRONG });
    const c = client(app);
    assert.equal((await c.call('POST', '/api/auth/login', { email: 'admin@cbini.com.br', password: 'errada-123' })).status, 401);
    const good = await c.call('POST', '/api/auth/login', { email: 'ADMIN@cbini.com.br', password: STRONG });
    assert.equal(good.status, 200);
    const stored = (db.prepare('SELECT id FROM sessions').all() as { id: string }[]).map((r) => r.id);
    assert.ok(!stored.includes(c.cookie.split('=')[1]), 'banco guarda só o hash do token');
    const forged = client(app); forged.cookie = `ximport_session=${stored[0]}`;
    assert.equal((await forged.call('GET', '/api/projects')).status, 401, 'hash do banco não funciona como cookie');
    await c.call('POST', '/api/auth/logout');
    assert.equal((await c.call('GET', '/api/projects')).status, 401);
    const d = client(app);
    for (let i = 0; i < 5; i++) await d.call('POST', '/api/auth/login', { email: 'admin@cbini.com.br', password: `errada-${i}` });
    assert.equal((await d.call('POST', '/api/auth/login', { email: 'admin@cbini.com.br', password: STRONG })).status, 423, 'bloqueado mesmo com a senha certa');
    const audit = (db.prepare("SELECT action, detail FROM audit_events WHERE action LIKE 'auth.%'").all() as { action: string; detail: string | null }[]);
    assert.ok(audit.some((a) => a.action === 'auth.login.failed'));
    assert.ok(!audit.some((a) => (a.detail ?? '').includes(STRONG)), 'senha nunca na auditoria');
  } finally { await close(); }
});

test('troca de senha revoga outras sessões; senha temporária obriga troca antes de usar o painel', async () => {
  const { app, db, close, dataDir } = await newApp({ auth: { mode: 'password' } });
  try {
    const token = (await readFile(path.join(dataDir, 'bootstrap-token'), 'utf8')).trim();
    const a = client(app); await a.call('POST', '/api/auth/setup', { token, email: 'admin@cbini.com.br', name: 'A', password: STRONG });
    const b = client(app); await b.call('POST', '/api/auth/login', { email: 'admin@cbini.com.br', password: STRONG });
    const ch = await a.call('POST', '/api/auth/password', { current: STRONG, next: 'Outra-Senha-Forte-42' });
    assert.equal(ch.json.revokedSessions, 1);
    assert.equal((await b.call('GET', '/api/projects')).status, 401, 'sessão antiga revogada');
    assert.equal((await a.call('GET', '/api/projects')).status, 200, 'sessão atual mantida');
    db.prepare('UPDATE users SET must_change_password = 1').run();
    assert.equal((await a.call('GET', '/api/projects')).json.code, 'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await a.call('GET', '/api/auth/state')).json.user && ((await a.call('GET', '/api/auth/state')).json.user as { mustChangePassword: boolean }).mustChangePassword, true);
  } finally { await close(); }
});

test('modo local recusado fora de loopback (nunca expor painel sem autenticação)', async () => {
  await assert.rejects(() => newApp({}, { host: '0.0.0.0', authMode: 'local' }), /loopback/);
});

test('projetos: renomear, lixeira recuperável, exclusão definitiva só admin + confirmação, snapshot compartilhado preservado', async () => {
  const { app, close, base, db } = await newApp();
  try {
    const c = client(app);
    const zip = buildZip([{ name: 'p/package.json', data: '{"name":"p"}' }, { name: 'p/src/a.ts', data: 'export const a = 1;\n' }]);
    const up = async (fields: Record<string, string>) => {
      const parts = [Buffer.from('--fx\r\nContent-Disposition: form-data; name="file"; filename="p.zip"\r\n\r\n'), zip, Buffer.from('\r\n')];
      for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--fx\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
      parts.push(Buffer.from('--fx--\r\n'));
      const r = await c.call('POST', '/api/imports/upload', Buffer.concat(parts), { 'content-type': 'multipart/form-data; boundary=fx' });
      assert.equal(r.status, 202, JSON.stringify(r.json));
      let it: ImportItem;
      do { await new Promise((x) => setTimeout(x, 5)); it = (await c.call('GET', `/api/imports/${r.json.importId}`)).json as unknown as ImportItem; } while (!['completed', 'failed', 'rejected'].includes(it.state));
      return it;
    };
    const a = await up({ name: 'Alfa' }); const b = await up({ name: 'Beta', allowDuplicate: 'true' });
    assert.equal((await c.call('PATCH', `/api/projects/${a.projectSlug}`, { name: 'Alfa Renomeado' })).status, 200);
    const list = (await c.call('GET', '/api/projects')).json.projects as ProjectListItem[];
    assert.ok(list.some((p) => p.name === 'Alfa Renomeado' && p.slug === a.projectSlug), 'slug estável');

    assert.equal((await c.call('DELETE', `/api/projects/${a.projectSlug}`, { confirm: 'errado' })).json.code, 'CONFIRMATION_REQUIRED');
    assert.equal((await c.call('POST', `/api/projects/${a.projectSlug}/purge`, { confirm: a.projectSlug })).json.code, 'NOT_ARCHIVED');
    assert.equal((await c.call('DELETE', `/api/projects/${a.projectSlug}`, { confirm: a.projectSlug })).status, 200);
    assert.ok(!((await c.call('GET', '/api/projects')).json.projects as ProjectListItem[]).some((p) => p.slug === a.projectSlug), 'some da lista');
    assert.ok(((await c.call('GET', '/api/projects?archived=1')).json.projects as ProjectListItem[]).some((p) => p.slug === a.projectSlug), 'aparece na lixeira');
    assert.equal((await c.call('POST', `/api/projects/${a.projectSlug}/restore`)).status, 200);
    assert.ok(((await c.call('GET', '/api/projects')).json.projects as ProjectListItem[]).some((p) => p.slug === a.projectSlug), 'restaurado');

    await c.call('DELETE', `/api/projects/${a.projectSlug}`, { confirm: a.projectSlug });
    const snapDir = path.join(base.snapshotsDir, a.contentHash!);
    const purge = await c.call('POST', `/api/projects/${a.projectSlug}/purge`, { confirm: a.projectSlug });
    assert.equal(purge.status, 200); assert.equal(purge.json.removedSnapshots, 0, 'snapshot ainda usado por Beta');
    await stat(snapDir);
    assert.equal((await c.call('GET', `/api/projects/${b.projectSlug}`)).status, 200, 'Beta intacto');

    await c.call('DELETE', `/api/projects/${b.projectSlug}`, { confirm: b.projectSlug });
    const p2 = await c.call('POST', `/api/projects/${b.projectSlug}/purge`, { confirm: b.projectSlug });
    assert.equal(p2.json.removedSnapshots, 1); assert.ok(Number(p2.json.reclaimedBytes) > 0);
    await assert.rejects(() => stat(snapDir), 'diretório órfão removido');
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM agent_assignments WHERE project_id > 0').get() as { n: number }).n, 0);
    const acts = (db.prepare("SELECT action FROM audit_events WHERE action LIKE 'project.%'").all() as { action: string }[]).map((x) => x.action);
    for (const x of ['project.renamed', 'project.archived', 'project.restored', 'project.purged']) assert.ok(acts.includes(x), x);
  } finally { await close(); }
});
