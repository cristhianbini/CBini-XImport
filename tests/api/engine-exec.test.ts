import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { buildApp, type BuildAppOptions } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import type { ImportItem, MissionDetail } from '../../api/contract.ts';
import { fixtureZip } from '../helpers/fixture.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';
import { SyntheticEngine, type Script } from '../helpers/synthetic-engine.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
const dataDir = path.join(work, 'exec');
const cfg = loadConfig({ host: '127.0.0.1', port: 0, storageReserveBytes: 0, dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 's'), uploadsDir: path.join(dataDir, 'u'), appDir: path.join(dataDir, 'app') });
await mkdir(cfg.appDir, { recursive: true }); await writeFile(path.join(cfg.appDir, 'index.html'), '<!doctype html>');

let script: Script = () => [];
const engine = new SyntheticEngine((t) => script(t));
type Built = Awaited<ReturnType<typeof buildApp>>;
const mk = (o: BuildAppOptions) => buildApp(cfg, o);
const callOn = (b: Built) => async (method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, ct?: string) => {
  const r = await b.app.inject({ method, url, payload: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body), headers: { ...(method !== 'GET' ? { 'x-ximport-request': '1' } : {}), ...(ct ? { 'content-type': ct } : body !== undefined ? { 'content-type': 'application/json' } : {}) } });
  return { status: r.statusCode, json: JSON.parse(r.payload || '{}') };
};

// Instância SEM motor (produção atual) e instância COM motor sintético (testes), sobre o mesmo banco.
const off = await mk({});
const offCall = callOn(off);
const parts = [Buffer.from('--fx\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\n'), await fixtureZip(), Buffer.from('\r\n--fx--\r\n')];
const up = await offCall('POST', '/api/imports/upload', Buffer.concat(parts), 'multipart/form-data; boundary=fx');
let it: ImportItem;
do { await new Promise((x) => setTimeout(x, 10)); it = (await offCall('GET', `/api/imports/${up.json.importId}`)).json; } while (!['completed', 'failed', 'rejected'].includes(it.state));
const slug = it.projectSlug!;
const missionId = (await offCall('POST', `/api/projects/${slug}/missions`, { mode: 'economico' })).json.id as number;
off.db.prepare("INSERT INTO engine_providers (id, kind, label, base_url, enabled, updated_by) VALUES ('oc','opencode','Sintético','http://127.0.0.1:9',1,'t')").run();
off.db.prepare("INSERT INTO engine_models (provider_id, model_ref, label, info_json, fetched_at) VALUES ('oc','sint/modelo','Modelo sintético','{}','x')").run();
off.db.prepare("INSERT INTO agent_assignments (project_id, role_id, provider_id, model_ref, enabled, updated_by) VALUES (0,'analyst','oc','sint/modelo',1,'t')").run();

test('sem motor conectado (situação de produção): execução recusada como indisponível', async () => {
  const r = await offCall('POST', `/api/missions/${missionId}/tasks/T01/run`);
  assert.equal(r.json.code, 'ENGINE_UNAVAILABLE');
  const m = (await offCall('GET', `/api/missions/${missionId}`)).json as MissionDetail;
  assert.equal(m.execution.enabled, false); assert.equal(m.execution.shareCode, false);
  await off.close();
});

const on = await mk({ engines: new Map([['oc', engine]]), engineExecution: true });
after(() => on.close());
const call = callOn(on);
const waitRun = async () => { for (let i = 0; i < 500; i++) { const m = (await call('GET', `/api/missions/${missionId}`)).json as MissionDetail; if (m.runs[0] && m.runs[0].state !== 'running') return m; await new Promise((x) => setTimeout(x, 10)); } throw new Error('execução não terminou'); };

test('analista somente leitura: executa, soma consumo, grava entregável como memória do agente; código-fonte NÃO enviado', async () => {
  script = () => [{ type: 'progress', step: 'lendo memória' }, { type: 'usage', inputTokens: 1200, outputTokens: 300, costUsd: 0.02 }, { type: 'artifact', doc: 'briefing', content: '# Briefing (agente)\n- fato' }, { type: 'finished', outcome: 'succeeded', summary: 'Contexto consolidado.' }];
  assert.equal((await call('POST', `/api/missions/${missionId}/tasks/T01/run`)).status, 202);
  const m = await waitRun();
  assert.equal(m.runs[0].state, 'succeeded'); assert.equal(m.runs[0].tokensIn, 1200); assert.equal(m.tasksList[0].state, 'done'); assert.match(m.tasksList[0].evidence!, /Contexto consolidado/);
  assert.ok(m.events.some((e) => e.type === 'engine.usage' && e.tokensIn === 1200));
  const sent = engine.started.at(-1)!;
  assert.equal(sent.scope.allowSourceCode, false); assert.match(sent.instructions, /DADO NÃO CONFIÁVEL/);
  assert.ok(sent.untrustedContext.every((c) => c.label === 'diagnóstico' || c.label.startsWith('memória:')), 'só diagnóstico e memória');
  const mem = (await call('GET', `/api/projects/${slug}/memory/briefing`)).json;
  assert.match(String(mem.content), /Briefing \(agente\)/);
  assert.equal((mem.versions as { source: string }[])[0].source, 'agent');
});

test('barreiras: tarefa que altera código exige sandbox; aprovação antes; modelo atribuído obrigatório', async () => {
  const m = (await call('GET', `/api/missions/${missionId}`)).json as MissionDetail;
  const dev = m.tasksList.find((t) => t.role === 'developer')!;
  assert.equal((await call('POST', `/api/missions/${missionId}/tasks/${dev.key}/run`)).json.code, 'SANDBOX_REQUIRED');
  assert.equal((await call('POST', `/api/missions/${missionId}/tasks/T02/run`)).json.code, 'INVALID_TRANSITION');
  await call('POST', `/api/missions/${missionId}/tasks/T02/action`, { action: 'approve' });
  assert.equal((await call('POST', `/api/missions/${missionId}/tasks/T02/run`)).json.code, 'MODEL_NOT_ASSIGNED');
});

test('uma execução por missão; cancelamento pelo operador; política de código liberada só por admin e auditada', async () => {
  on.db.prepare("INSERT INTO agent_assignments (project_id, role_id, provider_id, model_ref, enabled, updated_by) VALUES (0,'architect','oc','sint/modelo',1,'t')").run();
  script = () => 'hang';
  assert.equal((await call('PUT', `/api/projects/${slug}/engine-policy`, { shareCode: true })).status, 200);
  const r = await call('POST', `/api/missions/${missionId}/tasks/T02/run`);
  assert.equal(r.status, 202);
  assert.equal(engine.started.at(-1)!.scope.allowSourceCode, false, 'arquiteto não tem read:snapshot: mesmo liberado, não recebe código');
  await call('POST', `/api/missions/${missionId}/tasks/T01/action`, { action: 'reopen' });
  assert.equal((await call('POST', `/api/missions/${missionId}/tasks/T01/run`)).json.code, 'RUN_IN_PROGRESS');
  assert.equal((await call('POST', `/api/engine/runs/${r.json.runId}/cancel`)).status, 200);
  const m = await waitRun();
  assert.equal(m.runs[0].state, 'cancelled'); assert.equal(m.tasksList.find((t) => t.key === 'T02')!.state, 'failed');
  assert.ok(engine.cancelled.length >= 1);
  script = () => [{ type: 'finished', outcome: 'succeeded', summary: 'ok' }];
  assert.equal((await call('POST', `/api/missions/${missionId}/tasks/T01/run`)).status, 202);
  await waitRun();
  assert.equal(engine.started.at(-1)!.scope.allowSourceCode, true, 'analista com read:snapshot e política liberada');
  const audit = on.db.prepare("SELECT action FROM audit_events WHERE action LIKE 'engine.%'").all() as { action: string }[];
  for (const a of ['engine.policy.share_code', 'engine.run.started', 'engine.run.cancel']) assert.ok(audit.some((x) => x.action === a), a);
});

test('reinício durante execução: execução fica "interrompida" e a tarefa falha de forma explícita', async () => {
  on.db.prepare("INSERT INTO engine_runs (mission_id, task_key, engine, state) VALUES (?, 'T01', 'oc', 'running')").run(missionId);
  on.db.prepare("UPDATE mission_tasks SET state = 'running' WHERE mission_id = ? AND key = 'T01'").run(missionId);
  const again = await mk({});
  try {
    const m = (await callOn(again)('GET', `/api/missions/${missionId}`)).json as MissionDetail;
    assert.equal(m.runs[0].state, 'interrupted'); assert.equal(m.tasksList[0].state, 'failed'); assert.match(m.tasksList[0].result!, /reinício/);
  } finally { await again.close(); }
});
