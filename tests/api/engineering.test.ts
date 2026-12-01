import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { buildApp } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import type { EngineOverview, ImportItem, MissionDetail } from '../../api/contract.ts';
import { fixtureZip } from '../helpers/fixture.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));

/** Servidor OpenCode FALSO e local, só para o teste do catálogo (nenhum provedor real é contatado). */
let seenAuth = '';
const fake = http.createServer((req, res) => {
  seenAuth = String(req.headers.authorization ?? '');
  if (req.url !== '/api/model') { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify([
    { id: 'modelo-sintetico-grande', providerID: 'prov-teste', name: 'Sintético Grande', type: 'chat', capabilities: { tools: true, reasoning: true }, limit: { context: 400000 }, cost: { input: 10 } },
    { id: 'modelo-sintetico-leve', providerID: 'prov-teste', name: 'Sintético Leve', type: 'chat', capabilities: { tools: true }, cost: { input: 0.2 } },
    { id: 'imagem-sintetica', providerID: 'prov-teste', type: 'image' },
  ]));
});
await new Promise<void>((r) => fake.listen(0, '127.0.0.1', () => r()));
after(() => fake.close());
const fakeUrl = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;

const dataDir = path.join(work, 'eng');
const cfg = loadConfig({ host: '127.0.0.1', port: 0, storageReserveBytes: 0, dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 'snapshots'), uploadsDir: path.join(dataDir, 'uploads'), appDir: path.join(dataDir, 'app') });
await mkdir(cfg.appDir, { recursive: true }); await writeFile(path.join(cfg.appDir, 'index.html'), '<!doctype html>');
const { app, db, close } = await buildApp(cfg);
after(() => close());

async function call(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) {
  const r = await app.inject({ method, url, payload: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
    headers: { ...(method !== 'GET' ? { 'x-ximport-request': '1' } : {}), ...(Buffer.isBuffer(body) ? { 'content-type': 'multipart/form-data; boundary=fx' } : body !== undefined ? { 'content-type': 'application/json' } : {}) } });
  let json: Record<string, unknown> = {}; try { json = JSON.parse(r.payload); } catch { /* */ }
  return { status: r.statusCode, json };
}

const zip = await fixtureZip();
const up = await call('POST', '/api/imports/upload', Buffer.concat([Buffer.from('--fx\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\n'), zip, Buffer.from('\r\n--fx--\r\n')]));
let imp: ImportItem;
do { await new Promise((x) => setTimeout(x, 10)); imp = (await call('GET', `/api/imports/${up.json.importId}`)).json as unknown as ImportItem; } while (!['completed', 'failed', 'rejected'].includes(imp.state));
const slug = imp.projectSlug!;

test('overview honesto: motor de execução indisponível, sem catálogo inventado, sem missões', async () => {
  const o = (await call('GET', '/api/engine/overview')).json as unknown as EngineOverview;
  assert.equal(o.engine.available, false); assert.equal(o.sandboxAvailable, false);
  assert.equal(o.models.length, 0, 'nenhum modelo sem consulta real'); assert.equal(o.roles.length, 8);
  assert.equal(o.usage.tokensIn, 0);
});

test('provedor: URL validada; catálogo real via API (servidor falso local); credencial só por variável de ambiente', async () => {
  assert.equal((await call('PUT', '/api/engine/providers', { id: 'oc', kind: 'opencode', label: 'OpenCode', baseUrl: 'http://user:senha@127.0.0.1:1', enabled: true })).json.code, 'BAD_URL');
  assert.equal((await call('PUT', '/api/engine/providers', { id: 'oc', kind: 'opencode', label: 'OpenCode dedicado', baseUrl: fakeUrl, authEnv: 'XIMPORT_TEST_OC_TOKEN', enabled: true })).status, 200);
  const missing = await call('POST', '/api/engine/providers/oc/catalog');
  assert.equal(missing.status, 502); assert.match(String(missing.json.message), /XIMPORT_TEST_OC_TOKEN não definida/);
  process.env.XIMPORT_TEST_OC_TOKEN = 'CANARY_PROVIDER_TOKEN_0099';
  const ok = await call('POST', '/api/engine/providers/oc/catalog');
  assert.equal(ok.status, 200); assert.equal(ok.json.models, 2, 'modelos não-chat ignorados');
  assert.equal(seenAuth, 'Bearer CANARY_PROVIDER_TOKEN_0099');
  const dump = JSON.stringify(db.prepare('SELECT * FROM engine_providers').all()) + JSON.stringify(db.prepare('SELECT * FROM audit_events').all());
  assert.ok(!dump.includes('CANARY_PROVIDER_TOKEN_0099'), 'valor da credencial nunca gravado');
  delete process.env.XIMPORT_TEST_OC_TOKEN;
  const o = (await call('GET', '/api/engine/overview')).json as unknown as EngineOverview;
  const big = o.models.find((m) => m.modelRef === 'prov-teste/modelo-sintetico-grande')!;
  assert.deepEqual(big.info.capabilities.sort(), ['long_context', 'reasoning', 'tools']); assert.equal(big.info.costTier, 'high');
  assert.equal((await call('PUT', '/api/engine/assignments/architect', { providerId: 'oc', modelRef: 'inventado/modelo-x', enabled: true })).json.code, 'MODEL_NOT_IN_CATALOG');
  assert.equal((await call('PUT', '/api/engine/assignments/architect', { providerId: 'oc', modelRef: 'prov-teste/modelo-sintetico-grande', enabled: true })).status, 200);
});

test('missão: criação a partir do plano, aprovação, conclusão manual com evidência, journal, pausa, execução indisponível', async () => {
  const c = await call('POST', `/api/projects/${slug}/missions`, { mode: 'inteligente', title: 'Migração da fixture' });
  assert.equal(c.status, 201);
  const id = c.json.id as number;
  let m = (await call('GET', `/api/missions/${id}`)).json as unknown as MissionDetail;
  assert.equal(m.state, 'planned'); assert.ok(m.tasksList.length >= 5);
  assert.ok(m.sessionsDetail.length <= 5);
  assert.ok(m.sessionsDetail.some((s) => s.modelRef === 'prov-teste/modelo-sintetico-grande'), 'sessão do arquiteto usa o modelo atribuído');
  const [t1, t2] = m.tasksList;
  assert.equal((await call('POST', `/api/missions/${id}/tasks/${t2.key}/action`, { action: 'complete_manual' })).json.code, 'INVALID_TRANSITION', 'depende de T01');
  assert.equal((await call('POST', `/api/missions/${id}/tasks/${t1.key}/action`, { action: 'complete_manual', evidence: 'Revisei o briefing gerado.' })).status, 200);
  assert.equal((await call('POST', `/api/missions/${id}/tasks/${t2.key}/action`, { action: 'complete_manual' })).json.code, 'INVALID_TRANSITION', 'exige aprovação');
  assert.equal((await call('POST', `/api/missions/${id}/tasks/${t2.key}/action`, { action: 'approve', note: 'Escopo ok' })).status, 200);
  assert.equal((await call('POST', `/api/missions/${id}/tasks/${t2.key}/action`, { action: 'complete_manual' })).status, 200);
  const blocked = m.tasksList.find((t) => t.state === 'blocked')!;
  assert.equal((await call('POST', `/api/missions/${id}/tasks/${blocked.key}/action`, { action: 'approve' })).json.code, 'INVALID_TRANSITION');
  assert.equal((await call('POST', `/api/missions/${id}/run`)).json.code, 'ENGINE_UNAVAILABLE');
  assert.equal((await call('POST', `/api/missions/${id}/action`, { action: 'pause' })).status, 200);
  assert.equal((await call('POST', `/api/missions/${id}/tasks/${blocked.key}/action`, { action: 'skip' })).json.code, 'MISSION_INACTIVE');
  assert.equal((await call('POST', `/api/missions/${id}/action`, { action: 'resume' })).status, 200);
  m = (await call('GET', `/api/missions/${id}`)).json as unknown as MissionDetail;
  assert.equal(m.state, 'active');
  assert.equal(m.tasksList[0].evidence, 'Revisei o briefing gerado.');
  for (const t of ['mission.created', 'task.complete_manual', 'task.approve', 'mission.pause', 'mission.resume']) assert.ok(m.events.some((e) => e.type === t), t);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE action = 'mission.task' AND decision = 'approved'").get() as { n: number }).n, 1);
  assert.throws(() => db.prepare('UPDATE mission_events SET actor = ?').run('x'), /append-only/);
  assert.equal((await call('POST', `/api/missions/${id}/action`, { action: 'cancel' })).status, 200);
  m = (await call('GET', `/api/missions/${id}`)).json as unknown as MissionDetail;
  assert.equal(m.state, 'cancelled'); assert.ok(!m.tasksList.some((t) => ['pending', 'blocked'].includes(t.state)));
});

test('memória: gerada na primeira missão, edição cria versão nova e o histórico é preservado', async () => {
  const idx = (await call('GET', `/api/projects/${slug}/memory`)).json.docs as { doc: string; version: number; source: string }[];
  assert.equal(idx.length, 9); assert.ok(idx.every((d) => d.version === 1 && d.source === 'deterministic'));
  assert.equal((await call('PUT', `/api/projects/${slug}/memory/business_rules`, { content: '# Regras\n- Pedido exige cliente ativo.' })).json.version, 2);
  const cur = (await call('GET', `/api/projects/${slug}/memory/business_rules`)).json;
  assert.equal(cur.version, 2); assert.equal((cur.versions as unknown[]).length, 2);
  const v1 = (await call('GET', `/api/projects/${slug}/memory/business_rules?version=1`)).json;
  assert.match(String(v1.content), /Pendente/);
});
