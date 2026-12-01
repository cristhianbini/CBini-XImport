import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, readdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { openDb, migrate, verifyAuditChain, backupDb } from '../../db/index.ts';
import { ensureDefaults } from '../../db/repo.ts';
import { importZip, importGithub } from '../../jobs/pipeline.ts';
import type { PipelineCtx } from '../../jobs/pipeline.ts';
import { SafeError, verifySnapshot, createWorkcopy } from '../../safe/index.ts';
import { buildZip } from '../helpers/zipbuilder.ts';
import { fixtureZip, CANARIES, LEAKY_SOURCE, FAKE_SERVICE_JWT, FAKE_GH_TOKEN } from '../helpers/fixture.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));

function newCtx(sub: string, extra: Partial<PipelineCtx> = {}) {
  const dataDir = path.join(work, sub);
  const db = openDb(path.join(work, `${sub}.db`)); migrate(db); ensureDefaults(db);
  return { db, dataDir, actor: 'admin@cbini.test', storageReserveBytes: 0, ...extra } satisfies PipelineCtx;
}

async function zipFile(name: string, buf: Buffer) { const p = path.join(work, name); await writeFile(p, buf); return p; }
const count = (db: ReturnType<typeof openDb>, t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;

test('E2E ZIP: importa fixture Lovable, grava snapshot imutável e todos os metadados', async () => {
  const ctx = newCtx('e2e');
  const zip = await zipFile('app.zip', await fixtureZip([{ name: 'src/legacy/admin.ts', data: LEAKY_SOURCE }]));
  const out = await importZip(ctx, { zipPath: zip, name: 'Tarefas Lovable', originalName: 'app.zip' });

  const project = ctx.db.prepare('SELECT * FROM projects WHERE id = ?').get(out.projectId) as Record<string, unknown>;
  assert.equal(project.slug, 'tarefas-lovable'); assert.equal(project.state, 'planned');
  const imp = ctx.db.prepare('SELECT * FROM imports WHERE id = ?').get(out.importId) as Record<string, unknown>;
  assert.equal(imp.state, 'completed'); assert.equal(String(imp.archive_sha256).length, 64);
  assert.ok(count(ctx.db, 'files') > 15 && count(ctx.db, 'dependencies') > 10 && count(ctx.db, 'findings') > 5 && count(ctx.db, 'plan_steps') > 8);
  assert.equal(count(ctx.db, 'env_refs') > 3, true);
  assert.equal((ctx.db.prepare('SELECT overall FROM diagnostics').get() as { overall: string }).overall, 'blocking');
  assert.ok(!(await readdir(path.join(ctx.dataDir, 'tmp'))).length, 'tmp limpo');

  const snap = ctx.db.prepare('SELECT path FROM snapshots').get() as { path: string };
  await verifySnapshot(snap.path);
  assert.ok(!(await readdir(path.join(snap.path, 'tree'))).includes('.env'), '.env não vai ao snapshot');
  assert.deepEqual(verifyAuditChain(ctx.db), { ok: true, count: 2 });
  const sha = ctx.db.prepare("SELECT sha256 FROM files WHERE path = 'package.json'").get() as { sha256: string };
  assert.equal(sha.sha256.length, 64);
});

test('CANÁRIOS: nenhum valor sensível no arquivo SQLite (inclui WAL), no snapshot de .env nem na auditoria', async () => {
  const ctx = newCtx('canary');
  const zip = await zipFile('c.zip', await fixtureZip([{ name: 'src/legacy/admin.ts', data: LEAKY_SOURCE }]));
  await importZip(ctx, { zipPath: zip, name: 'Canary' });
  const backup = await backupDb(ctx.db, path.join(work, 'canary-backup.db'));
  const dumps = [await readFile(path.join(work, 'canary.db')), await readFile(path.join(work, 'canary.db-wal')).catch(() => Buffer.alloc(0)), await readFile(backup.path)];
  for (const buf of dumps) {
    const text = buf.toString('latin1');
    for (const c of [...CANARIES.filter((x) => x !== 'CANARY_DB_PASSWORD_0003'), FAKE_SERVICE_JWT, FAKE_GH_TOKEN, 'eyJhbGci']) assert.ok(!text.includes(c), `vazou no banco: ${c.slice(0, 14)}`);
  }
  // o único local em que o valor existe é o código-fonte original preservado no snapshot (documentado em docs/security.md)
  const snap = ctx.db.prepare('SELECT path FROM snapshots').get() as { path: string };
  assert.ok((await readFile(path.join(snap.path, 'tree/src/legacy/admin.ts'), 'utf8')).includes(FAKE_GH_TOKEN));
  const findings = ctx.db.prepare("SELECT * FROM findings WHERE category = 'secret'").all();
  assert.ok(findings.length >= 5);
});

test('snapshot e cópia de trabalho: editar a cópia não altera o snapshot', async () => {
  const ctx = newCtx('work');
  const out = await importZip(ctx, { zipPath: await zipFile('w.zip', await fixtureZip()), name: 'Work' });
  const snap = ctx.db.prepare('SELECT path FROM snapshots WHERE id = ?').get(out.snapshotId) as { path: string };
  const wc = path.join(ctx.dataDir, 'work', 'work');
  await createWorkcopy(snap.path, wc);
  await writeFile(path.join(wc, 'src/App.tsx'), '// editado');
  await verifySnapshot(snap.path);
  assert.notEqual(await readFile(path.join(snap.path, 'tree/src/App.tsx'), 'utf8'), '// editado');
});

test('reimportar o mesmo conteúdo reutiliza o snapshot em disco (dedupe) mas cria novo projeto', async () => {
  const ctx = newCtx('dedupe');
  const zip = await zipFile('d.zip', await fixtureZip());
  const a = await importZip(ctx, { zipPath: zip, name: 'Mesmo' });
  const b = await importZip(ctx, { zipPath: zip, name: 'Mesmo' });
  assert.equal(b.reused, true);
  assert.notEqual(a.projectId, b.projectId);
  assert.equal((ctx.db.prepare('SELECT slug FROM projects WHERE id = ?').get(b.projectId) as { slug: string }).slug, 'mesmo-2');
  assert.equal(await readdir(path.join(ctx.dataDir, 'snapshots')).then((l) => l.length), 1);
});

test('ZIP malicioso: rejeitado, registrado em imports e na auditoria, sem projeto e sem lixo em disco', async () => {
  const ctx = newCtx('evil');
  const zip = await zipFile('evil.zip', buildZip([{ name: 'ok.txt', data: 'x' }, { name: '../../etc/cron.d/x', data: 'pwn' }]));
  await assert.rejects(importZip(ctx, { zipPath: zip, name: 'Evil' }), (e) => e instanceof SafeError && e.code === 'PATH_TRAVERSAL');
  assert.equal(count(ctx.db, 'projects'), 0);
  const imp = ctx.db.prepare('SELECT state, failure_code FROM imports').get() as { state: string; failure_code: string };
  assert.deepEqual({ ...imp }, { state: 'rejected', failure_code: 'PATH_TRAVERSAL' });
  const ev = ctx.db.prepare("SELECT outcome FROM audit_events WHERE action = 'import.rejected'").all();
  assert.equal(ev.length, 1);
  assert.deepEqual(await readdir(path.join(ctx.dataDir, 'tmp')), []);
  assert.deepEqual(await readdir(path.join(ctx.dataDir, 'snapshots')).catch(() => []), []);
});

test('limites configuráveis são aplicados no pipeline', async () => {
  const ctx = newCtx('limits', { limits: { maxEntries: 5 } });
  await assert.rejects(importZip(ctx, { zipPath: await zipFile('l.zip', await fixtureZip()), name: 'L' }), (e) => e instanceof SafeError && e.code === 'LIMIT_ENTRIES');
});

test('cota: limite lógico esgotado bloqueia nova importação', async () => {
  const ctx = newCtx('quota');
  ctx.db.prepare("UPDATE settings SET value = '10' WHERE key = 'storage.logical_limit_bytes'").run();
  await assert.rejects(importZip(ctx, { zipPath: await zipFile('q.zip', await fixtureZip()), name: 'Q' }), (e) => e instanceof SafeError && (e.code === 'QUOTA_EXCEEDED' || e.code === 'LIMIT_TOTAL_SIZE'));
});

const pub = async () => [{ address: '140.82.112.3', family: 4 }];

test('GitHub (transporte simulado): baixa, valida, importa e registra o SHA do commit', async () => {
  const zipBuf = await fixtureZip();
  const seen: string[] = [];
  const ctx = newCtx('gh', {
    net: {
      resolve: pub,
      request: async (a) => {
        seen.push(a.url.href);
        if (a.url.hostname === 'github.com') return { status: 302, headers: { location: 'https://codeload.github.com/cbini/demo/legacy.zip/HEAD' }, body: Readable.from([]) };
        if (a.url.hostname === 'codeload.github.com') return { status: 200, headers: {}, body: Readable.from([zipBuf]) };
        return { status: 200, headers: {}, body: Readable.from([Buffer.from('a'.repeat(40))]) };
      },
    },
  });
  const out = await importGithub(ctx, { url: 'https://github.com/cbini/demo' });
  assert.equal((ctx.db.prepare('SELECT source_ref, source_type FROM projects WHERE id = ?').get(out.projectId) as { source_ref: string }).source_ref, 'cbini/demo');
  assert.equal((ctx.db.prepare('SELECT commit_sha FROM imports').get() as { commit_sha: string }).commit_sha, 'a'.repeat(40));
  assert.ok(seen.some((u) => u.includes('codeload.github.com')) && seen.some((u) => u.includes('api.github.com')));
  assert.deepEqual(await readdir(path.join(ctx.dataDir, 'tmp')), []);
});

test('GitHub: URL maliciosa/SSRF é rejeitada antes de qualquer requisição de rede', async () => {
  let requests = 0;
  const ctx = newCtx('gh-bad', { net: { resolve: pub, request: async () => { requests++; throw new Error('não deveria chamar'); } } });
  for (const url of ['http://169.254.169.254/latest', 'https://evil.com/a/b', 'https://github.com/a/b/tree/../../x', 'file:///etc/passwd']) {
    await assert.rejects(importGithub(ctx, { url }), (e) => e instanceof SafeError);
  }
  assert.equal(requests, 0);
  assert.equal(count(ctx.db, 'projects'), 0);
  assert.equal((ctx.db.prepare("SELECT COUNT(*) AS n FROM imports WHERE state = 'rejected'").get() as { n: number }).n, 4);
});

test('GitHub: redirecionamento para host interno é bloqueado e limpa o download', async () => {
  const ctx = newCtx('gh-redir', { net: { resolve: pub, request: async () => ({ status: 302, headers: { location: 'https://internal.corp/zip' }, body: Readable.from([]) }) } });
  await assert.rejects(importGithub(ctx, { url: 'https://github.com/a/b' }), (e) => e instanceof SafeError && e.code === 'URL_NOT_ALLOWED');
  assert.deepEqual(await readdir(path.join(ctx.dataDir, 'tmp')), []);
});

test('erro interno não vaza detalhes: registra INTERNAL com mensagem genérica', async () => {
  const ctx = newCtx('internal');
  await assert.rejects(importZip(ctx, { zipPath: path.join(work, 'nao-existe.zip'), name: 'X' }));
  const imp = ctx.db.prepare('SELECT state, failure_code, failure_message FROM imports').get() as Record<string, string>;
  assert.equal(imp.state, 'failed');
  assert.equal(imp.failure_code, 'INTERNAL');
  assert.equal(imp.failure_message, 'Falha interna durante a importação');
  assert.ok(!imp.failure_message.includes('nao-existe'));
});

test('cota física: reserva maior que o espaço livre do volume bloqueia a importação', async () => {
  const ctx = newCtx('phys', { storageReserveBytes: 10 ** 15 });
  await assert.rejects(importZip(ctx, { zipPath: await zipFile('p.zip', await fixtureZip()), name: 'P' }), (e) => e instanceof SafeError && e.code === 'QUOTA_EXCEEDED' && /physical/.test(e.message));
  assert.equal(count(ctx.db, 'projects'), 0);
});
