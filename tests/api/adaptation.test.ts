/**
 * Fluxo de API: importação do app FICTÍCIO de referência → prontidão → versão adaptada → diff → build simulado →
 * build real (aprovação) → implantação (aprovação) → marco "homologado". O executor é o SandboxRunner com backend
 * GRAVADOR, rodando como no processo separado (lê a fila em diretório); nada importado é executado.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir, readFile, readdir, lstat, access } from 'node:fs/promises';
import path from 'node:path';
import { buildApp } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import type { AdaptationOverview, AdaptationDiff, EvolutionOverview, ImportItem } from '../../api/contract.ts';
import { buildZip, type TestEntry } from '../helpers/zipbuilder.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';
import { RecorderBackend } from '../helpers/recorder-backend.ts';
import { SandboxRunner } from '../../sandbox/runner.ts';
import { claimNext, spoolDirs, writeAtomic } from '../../sandbox/spool.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
const dataDir = path.join(work, 'adp');
const cfg = loadConfig({ host: '127.0.0.1', port: 0, storageReserveBytes: 0, dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 'snapshots'), uploadsDir: path.join(dataDir, 'u'), appDir: path.join(dataDir, 'app') });
await mkdir(cfg.appDir, { recursive: true }); await writeFile(path.join(cfg.appDir, 'index.html'), '<!doctype html>');
const { app, close } = await buildApp(cfg);
after(() => close());
const call = async (method: 'GET' | 'POST', url: string, body?: unknown, ct?: string) => {
  const r = await app.inject({ method, url, payload: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body), headers: { ...(method === 'POST' ? { 'x-ximport-request': '1' } : {}), ...(ct ? { 'content-type': ct } : body !== undefined ? { 'content-type': 'application/json' } : {}) } });
  return { status: r.statusCode, json: r.headers['content-type']?.toString().startsWith('application/json') ? JSON.parse(r.payload || '{}') : {}, text: r.payload };
};
async function entries(dir: string, rel = ''): Promise<TestEntry[]> {
  const out: TestEntry[] = [];
  for (const n of await readdir(path.join(dir, rel))) { const r = rel ? `${rel}/${n}` : n; if ((await lstat(path.join(dir, r))).isDirectory()) out.push(...await entries(dir, r)); else out.push({ name: `reference-app/${r}`, data: await readFile(path.join(dir, r), 'utf8') }); }
  return out;
}
async function up(zip: Buffer, name: string) {
  const parts = [Buffer.from('--fx\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\n'), zip, Buffer.from(`\r\n--fx\r\nContent-Disposition: form-data; name="name"\r\n\r\n${name}\r\n--fx--\r\n`)];
  const r = await call('POST', '/api/imports/upload', Buffer.concat(parts), 'multipart/form-data; boundary=fx');
  let it: ImportItem;
  do { await new Promise((x) => setTimeout(x, 10)); it = (await call('GET', `/api/imports/${r.json.importId}`)).json; } while (!['completed', 'failed', 'rejected'].includes(it.state));
  return it;
}
const imp = await up(buildZip(await entries(path.resolve(import.meta.dirname, '../../examples/reference-app'))), 'Pedido Fácil');
const slug = imp.projectSlug!;
const backend = new RecorderBackend();
const runner = new SandboxRunner({ dataDir, image: 'docker.io/library/node:24-bookworm-slim', version: 'test', backend, health: { attempts: 2, intervalMs: 5, fetchImpl: backend.fetch } });
/** Simula o processo executor: consome a fila uma vez. */
const runOnce = async () => { for (let c = await claimNext(dataDir); c; c = await claimNext(dataDir)) await runner.runJob(c.job!); };
const overview = async () => (await call('GET', `/api/projects/${slug}/adaptation`)).json as AdaptationOverview;
let adaptationId = 0;

test('prontidão: app de referência suportado; sem executor conectado o painel diz por quê', async () => {
  assert.equal(imp.state, 'completed');
  const o = await overview();
  assert.ok(o.readiness!.supported, JSON.stringify(o.readiness!.checks.filter((c) => c.status === 'block')));
  assert.deepEqual(o.readiness!.publicEnv, ['PUBLIC_APP_TITLE']);
  assert.equal(o.runner.connected, false); assert.match(o.runner.reason!, /Nenhum executor/);
  assert.equal(o.release, null);
});

test('versão adaptada: variáveis desconhecidas recusadas; criação idempotente; marco "adaptado"; diff mostra a remoção', async () => {
  assert.equal((await call('POST', `/api/projects/${slug}/adaptations`, { publicEnv: { PUBLIC_OUTRA: 'x' } })).status, 400);
  assert.equal((await call('POST', `/api/projects/${slug}/adaptations`, { publicEnv: { DB_PASSWORD: 'x' } })).status, 400);
  const a = await call('POST', `/api/projects/${slug}/adaptations`, { publicEnv: { PUBLIC_APP_TITLE: 'Pedido Fácil' } });
  assert.equal(a.status, 200); adaptationId = a.json.id;
  const again = await call('POST', `/api/projects/${slug}/adaptations`, { publicEnv: { PUBLIC_APP_TITLE: 'Pedido Fácil' } });
  assert.equal(again.json.id, adaptationId); assert.ok(again.json.reused);
  const d = (await call('GET', `/api/projects/${slug}/adaptations/${adaptationId}/diff`)).json as AdaptationDiff;
  const html = d.files.find((f) => f.file === 'index.html')!;
  assert.ok(html.lines.some((l) => l.op === '-' && l.text.includes('gptengineer.js'))); assert.ok(!html.lines.some((l) => l.op === '+' && l.text.includes('gptengineer')));
  const evo = (await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview;
  assert.ok(evo.baselines.some((b) => b.kind === 'adapted'));
});

test('simulação: entra direto na fila, mostra os comandos e nunca conta como verificada', async () => {
  const j = await call('POST', `/api/projects/${slug}/jobs`, { adaptationId, kind: 'build', mode: 'simulate' });
  assert.equal(j.json.state, 'queued');
  await access(path.join(spoolDirs(dataDir).jobs, `${j.json.id}.json`));
  await runOnce();
  const job = (await overview()).jobs.find((x) => x.id === j.json.id)!;
  assert.equal(job.state, 'succeeded'); assert.equal(job.verified, false); assert.ok(job.result!.phases.every((p) => p.simulated));
  assert.equal(backend.runs.length, 0);
});

test('execução real exige aprovação de administrador; implantação só com build verificado; marco "homologado"', async () => {
  const b = await call('POST', `/api/projects/${slug}/jobs`, { adaptationId, kind: 'build', mode: 'apply' });
  assert.equal(b.json.state, 'awaiting_approval');
  await assert.rejects(() => access(path.join(spoolDirs(dataDir).jobs, `${b.json.id}.json`)), 'nada na fila antes da aprovação');
  assert.equal((await call('POST', `/api/projects/${slug}/jobs`, { adaptationId, kind: 'deploy', mode: 'apply', buildJobId: b.json.id })).status, 409);
  assert.equal((await call('POST', `/api/projects/${slug}/jobs/${b.json.id}/decision`, { approve: true })).json.state, 'queued');
  assert.equal((await call('POST', `/api/projects/${slug}/jobs/${b.json.id}/decision`, { approve: true })).status, 409, 'decisão única');
  await runOnce();
  let o = await overview();
  const built = o.jobs.find((x) => x.id === b.json.id)!;
  assert.equal(built.state, 'succeeded'); assert.ok(built.verified); assert.ok(built.result!.artifact);
  const log = await call('GET', `/api/projects/${slug}/jobs/${b.json.id}/logs/build`);
  assert.equal(log.status, 200); assert.match(log.text, /podman run --rm --pull=never/);
  assert.equal((await call('GET', `/api/projects/${slug}/jobs/${b.json.id}/logs/..%2F..%2Fx`)).status, 404);

  const d = await call('POST', `/api/projects/${slug}/jobs`, { adaptationId, kind: 'deploy', mode: 'apply', buildJobId: b.json.id });
  assert.equal(d.json.state, 'awaiting_approval');
  await call('POST', `/api/projects/${slug}/jobs/${d.json.id}/decision`, { approve: true });
  await runOnce();
  o = await overview();
  const dep = o.jobs.find((x) => x.id === d.json.id)!;
  assert.ok(dep.verified, dep.result?.summary); assert.equal(o.release!.artifactHash, built.result!.artifact!.hash); assert.equal(o.release!.url, `http://127.0.0.1:${o.port}/`);
  const evo = (await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview;
  assert.ok(evo.baselines.some((x) => x.kind === 'homologated' && x.source === 'deploy'));
});

test('rejeição, cancelamento e resultado adulterado', async () => {
  const r = await call('POST', `/api/projects/${slug}/jobs`, { adaptationId, kind: 'rollback', mode: 'apply' });
  assert.equal((await call('POST', `/api/projects/${slug}/jobs/${r.json.id}/decision`, { approve: false, note: 'não agora' })).json.state, 'rejected');
  const c = await call('POST', `/api/projects/${slug}/jobs`, { adaptationId, kind: 'build', mode: 'simulate' });
  assert.equal((await call('POST', `/api/projects/${slug}/jobs/${c.json.id}/cancel`)).status, 200);
  await assert.rejects(() => access(path.join(spoolDirs(dataDir).jobs, `${c.json.id}.json`)));
  // Resultado gravado por um "executor" adulterado alegando sucesso verificado com verificação reprovada.
  const t = await call('POST', `/api/projects/${slug}/jobs`, { adaptationId, kind: 'build', mode: 'simulate' });
  await claimNext(dataDir);
  await writeAtomic(path.join(spoolDirs(dataDir).results, `${t.json.id}.json`), { v: 1, id: t.json.id, kind: 'build', mode: 'apply', state: 'succeeded', verified: true, summary: 'confie em mim', phases: [], checks: [{ id: 'output', ok: false, detail: '' }], artifact: null, release: null, evidenceSha256: null, runner: { version: 'x', podman: null, rootless: null }, startedAt: '', finishedAt: '' });
  const job = (await overview()).jobs.find((x) => x.id === t.json.id)!;
  assert.equal(job.verified, false);
  // Projeto alheio não enxerga/aciona adaptação deste.
  assert.equal((await call('POST', `/api/projects/nao-existe/jobs`, { adaptationId, kind: 'build', mode: 'simulate' })).status, 404);
});
