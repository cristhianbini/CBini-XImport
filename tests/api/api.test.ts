import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { buildApp, VERSION, type BuildAppOptions } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import type { ImportItem, ProjectDetail, ProjectListItem, OverviewData } from '../../api/contract.ts';
import { buildZip } from '../helpers/zipbuilder.ts';
import { fixtureZip, CANARIES } from '../helpers/fixture.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));

let n = 0;
type App = Awaited<ReturnType<typeof buildApp>>;

async function newApp(opts: BuildAppOptions = {}, dataDir = path.join(work, `a${++n}`)) {
  const base = loadConfig({
    host: '127.0.0.1', port: 0, storageReserveBytes: 0, dataDir,
    dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 'snapshots'), uploadsDir: path.join(dataDir, 'uploads'), appDir: path.join(dataDir, 'app-empty'),
  });
  await mkdir(base.appDir, { recursive: true });
  await writeFile(path.join(base.appDir, 'index.html'), '<!doctype html><html><body>ok</body></html>');
  const built = await buildApp(base, opts);
  return { ...built, base, dataDir };
}

async function call(app: App['app'], method: 'GET' | 'POST', url: string, body?: string | Buffer, contentType?: string, headers: Record<string, string> = {}) {
  const res = await app.inject({ method, url, payload: body, headers: { ...(method === 'POST' ? { 'x-ximport-request': '1' } : {}), ...(contentType ? { 'content-type': contentType } : {}), ...headers } });
  let json: unknown = null;
  try { json = JSON.parse(res.payload); } catch { json = null; }
  return { status: res.statusCode, text: res.payload, json, headers: res.headers };
}

function multipart(parts: { name: string; filename?: string; content: Buffer | string }[]): Buffer {
  const b: Buffer[] = [];
  for (const p of parts) {
    b.push(Buffer.from(`--fx\r\nContent-Disposition: form-data; name="${p.name}"${p.filename ? `; filename="${p.filename}"` : ''}\r\n${p.filename ? 'Content-Type: application/zip\r\n' : ''}\r\n`));
    b.push(Buffer.isBuffer(p.content) ? p.content : Buffer.from(p.content));
    b.push(Buffer.from('\r\n'));
  }
  b.push(Buffer.from('--fx--\r\n'));
  return Buffer.concat(b);
}
const MP = 'multipart/form-data; boundary=fx';

/** Envia um ZIP. Os campos vão DEPOIS do arquivo de propósito (regressão: a 0.2.x ignorava campos após o arquivo). */
async function upload(app: App['app'], zip: Buffer, fields: Record<string, string> = {}) {
  return call(app, 'POST', '/api/imports/upload', multipart([{ name: 'file', filename: 'p.zip', content: zip }, ...Object.entries(fields).map(([name, content]) => ({ name, content }))]), MP);
}

async function waitImport(app: App['app'], id: number): Promise<ImportItem> {
  for (let i = 0; i < 2000; i++) {
    const r = await call(app, 'GET', `/api/imports/${id}`);
    const it = r.json as ImportItem;
    if (['completed', 'failed', 'rejected'].includes(it.state)) return it;
    await new Promise((res) => setTimeout(res, 10));
  }
  throw new Error('importação não terminou');
}

async function importOk(app: App['app'], zip: Buffer, fields: Record<string, string> = {}): Promise<ImportItem> {
  const r = await upload(app, zip, fields);
  assert.equal(r.status, 202, r.text);
  const it = await waitImport(app, (r.json as { importId: number }).importId);
  assert.equal(it.state, 'completed', JSON.stringify(it));
  return it;
}

const detail = async (app: App['app'], slug: string, q = '') => (await call(app, 'GET', `/api/projects/${slug}${q}`)).json as ProjectDetail;

/** Projeto sintético B, propositalmente diferente da fixture Lovable (A). */
const projectB = () => buildZip([
  { name: 'b/package.json', data: JSON.stringify({ name: 'b', scripts: { postinstall: 'node setup.js' }, dependencies: { express: '4.21.0', stripe: '16.0.0' } }) },
  { name: 'b/src/server.ts', data: 'import express from "express";\nconst k = process.env.UNIQUE_B_VAR;\nconst app = express();\napp.listen(3000);\n' },
  { name: 'b/README.md', data: '# Projeto B\n' },
]);

// ------------------------------------------------------------------

test('GET /api/health: versão única do package.json e versão das regras', async () => {
  const { app, close } = await newApp();
  try {
    const pkg = JSON.parse(await readFile(path.resolve(import.meta.dirname, '../../package.json'), 'utf8'));
    const j = (await call(app, 'GET', '/api/health')).json as { version: string; rulesVersion: string; storage: { effectiveRemainingBytes: number } };
    assert.equal(j.version, pkg.version); assert.equal(VERSION, pkg.version);
    assert.match(j.rulesVersion, /^\d+\.\d+\.\d+$/);
    assert.equal(typeof j.storage.effectiveRemainingBytes, 'number');
  } finally { await close(); }
});

test('upload: 202 + progresso real (linha do tempo) + nome enviado após o arquivo é respeitado', async () => {
  const { app, close } = await newApp();
  try {
    const it = await importOk(app, await fixtureZip(), { name: 'Demo local' });
    assert.equal(it.projectName, 'Demo local');
    assert.equal(it.outcome, 'created');
    const states = it.steps.map((s) => s.state);
    for (const s of ['queued', 'validating', 'extracting', 'scanning', 'reporting', 'completed']) assert.ok(states.includes(s), `passo ${s} ausente: ${states}`);
    assert.ok(it.elapsedMs >= 0 && it.contentHash && it.fileCount! > 0);
    const list = (await call(app, 'GET', '/api/projects')).json as { projects: ProjectListItem[] };
    assert.equal(list.projects.length, 1);
    const p = list.projects[0];
    assert.equal(p.versions, 1); assert.ok(p.files > 0); assert.ok(p.findings.critical + p.findings.high + p.findings.medium > 0); assert.ok(p.overall);
    const hist = (await call(app, 'GET', '/api/imports')).json as { imports: ImportItem[] };
    assert.equal(hist.imports[0].id, it.id);
  } finally { await close(); }
});

test('ISOLAMENTO: dois projetos distintos nunca compartilham plano, achados, variáveis ou relatório', async () => {
  const { app, close } = await newApp();
  try {
    const a = await importOk(app, await fixtureZip(), { name: 'Projeto A' });
    const b = await importOk(app, projectB(), { name: 'Projeto B' });
    const da = await detail(app, a.projectSlug!); const db = await detail(app, b.projectSlug!);

    for (const d of [da, db]) {
      const keys = d.current!.plan.map((s) => s.id);
      assert.equal(new Set(keys).size, keys.length, `passos repetidos (mistura entre projetos): ${keys}`);
    }
    assert.notDeepEqual(da.current!.plan.map((s) => s.title), db.current!.plan.map((s) => s.title));
    assert.ok(!da.current!.plan.some((s) => s.capability === 'dependencies'), 'A não tem riscos de dependência');
    assert.ok(db.current!.plan.some((s) => s.capability === 'dependencies'), 'B tem script postinstall');
    assert.ok(!db.current!.plan.some((s) => s.capability === 'auth'), 'B não usa Supabase Auth');

    const envA = da.current!.env.map((e) => e.name); const envB = db.current!.env.map((e) => e.name);
    assert.ok(envB.includes('UNIQUE_B_VAR') && !envA.includes('UNIQUE_B_VAR'));
    assert.ok(!envB.some((n) => /SUPABASE/.test(n)));
    assert.ok(db.current!.findings.some((f) => f.code === 'deps.lifecycle_script') && !da.current!.findings.some((f) => f.code === 'deps.lifecycle_script'));

    const ra = (await call(app, 'GET', `/api/projects/${a.projectSlug}/report.md`)).text;
    const rb = (await call(app, 'GET', `/api/projects/${b.projectSlug}/report.md`)).text;
    assert.ok(!ra.includes('UNIQUE_B_VAR') && rb.includes('UNIQUE_B_VAR'));
    assert.ok(!rb.includes('SUPABASE'));
    assert.ok(rb.includes('Stripe'), 'integração financeira de B no relatório de B');
    assert.ok(!ra.includes('Pagamentos: Stripe'));
  } finally { await close(); }
});

test('RELATÓRIO = JSON: achados, variáveis e plano do Markdown batem com a API (regressão do relatório vazio)', async () => {
  const { app, close } = await newApp();
  try {
    const it = await importOk(app, await fixtureZip(), { name: 'Relatório' });
    const d = await detail(app, it.projectSlug!);
    const md = (await call(app, 'GET', `/api/projects/${it.projectSlug}/report.md`)).text;
    assert.match(md, /Relatório de engenharia — Relatório/);
    assert.ok(d.current!.findings.length > 0 && d.current!.env.length > 0 && d.current!.plan.length > 0);
    assert.match(md, new RegExp(`- Achados: ${d.current!.findings.length} `));
    for (const e of d.current!.env) assert.ok(md.includes(`\`${e.name}\``), `variável ${e.name} ausente no relatório`);
    for (const s of d.current!.plan) assert.ok(md.includes(`**${s.id}** ${s.title}`), `passo ${s.id} ausente no relatório`);
    for (const f of d.current!.findings) assert.ok(md.includes(f.title), `achado ausente: ${f.title}`);
    assert.match(md, /## Arquitetura/); assert.match(md, /## Inventário de tecnologias/);
    const dl = await call(app, 'GET', `/api/projects/${it.projectSlug}/report.md?download=1`);
    assert.match(String(dl.headers['content-disposition']), /attachment/);
  } finally { await close(); }
});

test('DUPLICIDADE: mesmo ZIP → 409 com candidatos; allowDuplicate cria projeto independente; version → unchanged/new_version; rollback', async () => {
  const { app, close } = await newApp();
  try {
    const zip = await fixtureZip();
    const first = await importOk(app, zip, { name: 'Original' });
    const dup = await upload(app, zip, { name: 'Cópia' });
    assert.equal(dup.status, 409);
    const j = dup.json as { code: string; candidates: { slug: string; reason: string }[] };
    assert.equal(j.code, 'DUPLICATE'); assert.equal(j.candidates[0].slug, first.projectSlug); assert.equal(j.candidates[0].reason, 'same_archive');

    const indep = await importOk(app, zip, { name: 'Cópia', allowDuplicate: 'true' });
    assert.notEqual(indep.projectId, first.projectId);
    const list = (await call(app, 'GET', '/api/projects')).json as { projects: ProjectListItem[] };
    assert.ok(list.projects.every((p) => p.sameContentAs === 1), 'cada um aponta o outro como conteúdo idêntico');

    const same = await importOk(app, zip, { mode: 'version', projectSlug: first.projectSlug! });
    assert.equal(same.outcome, 'unchanged');
    const v2zip = await fixtureZip([{ name: 'src/novo.ts', data: 'export const v = 2;\n' }]);
    const v2 = await importOk(app, v2zip, { mode: 'version', projectSlug: first.projectSlug! });
    assert.equal(v2.outcome, 'new_version'); assert.equal(v2.projectId, first.projectId);
    let d = await detail(app, first.projectSlug!);
    assert.equal(d.versions.length, 2);
    const [newest, oldest] = d.versions;
    assert.ok(newest.current && !oldest.current);
    assert.equal(d.current!.snapshot.id, newest.id);

    const rb = await call(app, 'POST', `/api/projects/${first.projectSlug}/current`, JSON.stringify({ snapshotId: oldest.id }), 'application/json');
    assert.equal(rb.status, 200);
    d = await detail(app, first.projectSlug!);
    assert.equal(d.current!.snapshot.id, oldest.id);
    const old = await detail(app, first.projectSlug!, `?snapshot=${newest.id}`);
    assert.equal(old.current!.snapshot.id, newest.id, 'versão anterior continua consultável');

    const other = await detail(app, indep.projectSlug!);
    const cross = await call(app, 'POST', `/api/projects/${first.projectSlug}/current`, JSON.stringify({ snapshotId: other.current!.snapshot.id }), 'application/json');
    assert.equal(cross.status, 404, 'snapshot de outro projeto é recusado');
    const crossRead = await call(app, 'GET', `/api/projects/${first.projectSlug}?snapshot=${other.current!.snapshot.id}`);
    assert.equal(crossRead.status, 404);
    assert.equal(d.deletionImpact.sharedHashes.length, 1, 'snapshot compartilhado não seria liberado na exclusão');
  } finally { await close(); }
});

test('DUPLICIDADE GitHub: mesma origem (case-insensitive) → 409 antes de qualquer acesso à rede', async () => {
  let netCalls = 0;
  const { app, db, close } = await newApp({ net: { resolve: async () => { netCalls++; return [{ address: '140.82.112.3', family: 4 }]; }, request: async () => { netCalls++; throw new Error('sem rede'); } } });
  try {
    db.prepare("INSERT INTO projects (slug, name, source_type, source_ref, source_key, state) VALUES ('demo','Demo','github','cbini/demo','github:cbini/demo','planned')").run();
    const r = await call(app, 'POST', '/api/imports/github', JSON.stringify({ url: 'https://github.com/CBini/Demo' }), 'application/json');
    assert.equal(r.status, 409); assert.equal((r.json as { code: string }).code, 'DUPLICATE');
    const q = await call(app, 'GET', '/api/imports/duplicates?url=https://github.com/cbini/demo/tree/main');
    assert.equal((q.json as { candidates: unknown[] }).candidates.length, 1);
    assert.equal(netCalls, 0);
  } finally { await close(); }
});

test('upload malicioso (ZIP Slip): rejeitado no processamento, com código e auditoria', async () => {
  const { app, close } = await newApp();
  try {
    const r = await upload(app, buildZip([{ name: 'ok.txt', data: 'x' }, { name: '../../evil.txt', data: 'y' }]));
    assert.equal(r.status, 202);
    const it = await waitImport(app, (r.json as { importId: number }).importId);
    assert.equal(it.state, 'rejected'); assert.equal(it.failureCode, 'PATH_TRAVERSAL');
    const ev = (await call(app, 'GET', '/api/audit')).json as { events: { action: string }[] };
    assert.ok(ev.events.some((e) => e.action === 'import.rejected'));
    assert.equal(((await call(app, 'GET', '/api/projects')).json as { projects: unknown[] }).projects.length, 0);
  } finally { await close(); }
});

test('GitHub: URL fora da allowlist → 400 imediato e registrado no histórico', async () => {
  const { app, close } = await newApp();
  try {
    const r = await call(app, 'POST', '/api/imports/github', JSON.stringify({ url: 'https://evil.com/a/b' }), 'application/json');
    assert.equal(r.status, 400); assert.equal((r.json as { code: string }).code, 'URL_NOT_ALLOWED');
    const hist = (await call(app, 'GET', '/api/imports')).json as { imports: ImportItem[] };
    assert.equal(hist.imports[0].state, 'rejected');
  } finally { await close(); }
});

test('GitHub: redirecionamento para host não permitido → rejeitado sem persistir projeto', async () => {
  const { app, close } = await newApp({
    net: {
      resolve: async () => [{ address: '140.82.112.3', family: 4 }],
      request: async (a: { url: URL }) => (a.url.pathname === '/' ? { status: 302, headers: { location: 'https://evil.example/x.zip' }, body: Readable.from([]) } : { status: 302, headers: { location: 'https://evil.example/x.zip' }, body: Readable.from([]) }),
    },
  });
  try {
    const r = await call(app, 'POST', '/api/imports/github', JSON.stringify({ url: 'https://github.com/cbini/demo' }), 'application/json');
    assert.equal(r.status, 202);
    const it = await waitImport(app, (r.json as { importId: number }).importId);
    assert.ok(['rejected', 'failed'].includes(it.state));
    assert.deepEqual(((await call(app, 'GET', '/api/projects')).json as { projects: unknown[] }).projects, []);
  } finally { await close(); }
});

test('reanálise: regras atuais sobre o snapshot existente, preservando nomes vindos do .env', async () => {
  const { app, close } = await newApp();
  try {
    const it = await importOk(app, await fixtureZip(), { name: 'Re' });
    const before = await detail(app, it.projectSlug!);
    const r = await call(app, 'POST', `/api/projects/${it.projectSlug}/reanalyze`);
    assert.equal(r.status, 200, r.text);
    const afterD = await detail(app, it.projectSlug!);
    assert.deepEqual(afterD.current!.env.map((e) => e.name), before.current!.env.map((e) => e.name));
    assert.equal(afterD.current!.findings.length, before.current!.findings.length);
    assert.equal(afterD.current!.plan.length, before.current!.plan.length);
    assert.equal(afterD.current!.diagnostic!.stale, false);
  } finally { await close(); }
});

test('importação interrompida por reinício vira falha explícita (INTERRUPTED), nunca "processando" eterno', async () => {
  const dataDir = path.join(work, 'restart');
  const first = await newApp({}, dataDir);
  first.db.prepare("INSERT INTO imports (kind, ref, actor, state) VALUES ('zip','x.zip','t','scanning')").run();
  await first.close();
  const second = await newApp({}, dataDir);
  try {
    const it = (await call(second.app, 'GET', '/api/imports/1')).json as ImportItem;
    assert.equal(it.state, 'failed'); assert.equal(it.failureCode, 'INTERRUPTED');
  } finally { await second.close(); }
});

test('segredos CANÁRIO: nada vaza em JSON, relatório, histórico ou auditoria', async () => {
  const { app, close } = await newApp();
  try {
    const it = await importOk(app, await fixtureZip([{ name: 'src/legacy/admin.ts', data: `const token = "ghp_${'a'.repeat(40)}";\nconst password = "CANARY_DB_PASSWORD_0003";\n` }]), { name: 'Canary' });
    const bodies = [
      (await call(app, 'GET', `/api/projects/${it.projectSlug}`)).text, (await call(app, 'GET', `/api/projects/${it.projectSlug}/report.md`)).text,
      (await call(app, 'GET', '/api/imports')).text, (await call(app, 'GET', '/api/audit')).text, (await call(app, 'GET', '/api/overview')).text,
    ];
    for (const body of bodies) for (const c of CANARIES) assert.ok(!body.includes(c), `vazou ${c}`);
  } finally { await close(); }
});

test('overview: indicadores calculados a partir do banco (não estáticos)', async () => {
  const { app, close } = await newApp();
  try {
    let o = (await call(app, 'GET', '/api/overview')).json as OverviewData;
    assert.equal(o.projects.total, 0); assert.equal(o.imports.total, 0);
    await importOk(app, projectB(), { name: 'B' });
    o = (await call(app, 'GET', '/api/overview')).json as OverviewData;
    assert.equal(o.projects.total, 1); assert.equal(o.imports.completed, 1); assert.ok(o.findings.medium >= 1); assert.ok(o.recent.length > 0);
  } finally { await close(); }
});

test('Cloudflare Access ativo: falha FECHADA sem JWT e ignora emissor vindo do cliente', async () => {
  const { app, close } = await newApp({ auth: { enabled: true, audience: 'aud-tag', team: 'cbini-test' } });
  try {
    assert.equal((await call(app, 'GET', '/api/projects')).status, 403);
    assert.equal((await call(app, 'GET', '/api/projects', undefined, undefined, { 'cf-access-jwt-assertion': 'a.b.c', 'cf-access-aud': 'https://evil.example' })).status, 403);
    assert.equal((await call(app, 'POST', '/api/imports/github', JSON.stringify({ url: 'https://github.com/a/b' }), 'application/json')).status, 403);
    assert.equal((await call(app, 'GET', '/api/health')).status, 200);
  } finally { await close(); }
  const noTeam = await newApp({ auth: { enabled: true, audience: 'aud-tag' } });
  try { assert.equal((await call(noTeam.app, 'GET', '/api/me')).json && ((await call(noTeam.app, 'GET', '/api/me')).json as { principal: unknown }).principal, null); } finally { await noTeam.close(); }
});

test('rotas removidas: arquivo bruto do snapshot e stub /api/codes não existem; cabeçalho não escapa do rate limit', async () => {
  const { app, close } = await newApp({ rateMax: 3 });
  try {
    assert.equal((await call(app, 'GET', '/api/projects/x/file/README')).status, 404);
    assert.equal((await call(app, 'GET', '/api/codes/x')).status, 404);
    let limited = 0;
    for (let i = 0; i < 6; i++) if ((await call(app, 'GET', '/api/me', undefined, undefined, { 'x-import-internal': '1' })).status === 429) limited++;
    assert.ok(limited > 0, 'x-import-internal não pode desativar o rate limit');
  } finally { await close(); }
});

test('cabeçalhos: CSP restritiva, frame-ancestors none, noindex e sem x-powered-by', async () => {
  const { app, close } = await newApp();
  try {
    const r = await app.inject({ method: 'GET', url: '/api/health' });
    const csp = String(r.headers['content-security-policy'] ?? '');
    assert.match(csp, /default-src 'self'/); assert.match(csp, /frame-ancestors 'none'/);
    assert.match(String(r.headers['x-robots-tag']), /noindex/);
    assert.ok(!r.headers['x-powered-by']);
    const ui = await call(app, 'GET', '/', undefined, undefined, { accept: 'text/html' });
    assert.equal(ui.status, 200); assert.match(ui.text, /<!doctype html>/);
  } finally { await close(); }
});

test('CSRF e DNS rebinding: mutação sem cabeçalho próprio, cross-site ou com Host estranho é recusada', async () => {
  const { app, close } = await newApp();
  try {
    const noHeader = await app.inject({ method: 'POST', url: '/api/imports/upload', payload: multipart([{ name: 'file', filename: 'p.zip', content: projectB() }]), headers: { 'content-type': MP } });
    assert.equal(noHeader.statusCode, 403); assert.equal(JSON.parse(noHeader.payload).code, 'CSRF');
    const cross = await call(app, 'POST', '/api/imports/github', JSON.stringify({ url: 'https://github.com/a/b' }), 'application/json', { 'sec-fetch-site': 'cross-site' });
    assert.equal(cross.status, 403);
    const rebind = await call(app, 'GET', '/api/projects', undefined, undefined, { host: 'attacker.example:8787' });
    assert.equal(rebind.status, 421);
    assert.equal((await call(app, 'GET', '/api/projects', undefined, undefined, { host: '127.0.0.1:8787' })).status, 200);
    assert.equal(((await call(app, 'GET', '/api/imports')).json as { imports: unknown[] }).imports.length, 0, 'nada foi importado');
  } finally { await close(); }
});
