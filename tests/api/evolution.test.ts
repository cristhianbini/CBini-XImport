import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { buildApp } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import type { EvolutionOverview, ImportItem, MissionDetail, SnapshotDiffView } from '../../api/contract.ts';
import { fixtureZip } from '../helpers/fixture.ts';
import { buildZip } from '../helpers/zipbuilder.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
const dataDir = path.join(work, 'evo');
const cfg = loadConfig({ host: '127.0.0.1', port: 0, storageReserveBytes: 0, dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 's'), uploadsDir: path.join(dataDir, 'u'), appDir: path.join(dataDir, 'app') });
await mkdir(cfg.appDir, { recursive: true }); await writeFile(path.join(cfg.appDir, 'index.html'), '<!doctype html>');
const { app, close } = await buildApp(cfg);
after(() => close());
const call = async (method: 'GET' | 'POST', url: string, body?: unknown, ct?: string) => {
  const r = await app.inject({ method, url, payload: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body), headers: { ...(method === 'POST' ? { 'x-ximport-request': '1' } : {}), ...(ct ? { 'content-type': ct } : body !== undefined ? { 'content-type': 'application/json' } : {}) } });
  return { status: r.statusCode, json: JSON.parse(r.payload || '{}') };
};
async function up(zip: Buffer, fields: Record<string, string>) {
  const parts = [Buffer.from('--fx\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\n'), zip, Buffer.from('\r\n')];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--fx\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(Buffer.from('--fx--\r\n'));
  const r = await call('POST', '/api/imports/upload', Buffer.concat(parts), 'multipart/form-data; boundary=fx');
  let it: ImportItem;
  do { await new Promise((x) => setTimeout(x, 10)); it = (await call('GET', `/api/imports/${r.json.importId}`)).json; } while (!['completed', 'failed', 'rejected'].includes(it.state));
  return it;
}
const v1 = await up(await fixtureZip(), { name: 'Sistema' });
const slug = v1.projectSlug!;
await up(await fixtureZip([{ name: 'src/nova.ts', data: 'export const nova = true;\n' }]), { mode: 'version', projectSlug: slug });
const other = await up(buildZip([{ name: 'o/a.txt', data: 'outro' }]), { name: 'Outro' });

test('linha de vida: cada importação gera marco "importado"; sem publicação a divergência é desconhecida', async () => {
  const o = (await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview;
  assert.equal(o.baselines.filter((b) => b.kind === 'imported').length, 2);
  assert.equal(o.published, null); assert.equal(o.defaultDivergence.status, 'unknown');
  assert.ok(Object.keys(o.categories).includes('database'));
});

test('comparação real entre versões (por hash) e recusa de versão de outro projeto', async () => {
  const o = (await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview;
  const [newest, oldest] = o.versions;
  const d = (await call('GET', `/api/projects/${slug}/compare?from=${oldest.id}&to=${newest.id}`)).json as SnapshotDiffView;
  assert.deepEqual(d.counts, { added: 1, removed: 0, modified: 0 }); assert.deepEqual(d.added, ['src/nova.ts']); assert.ok(d.unchanged > 5);
  const ov = (await call('GET', `/api/projects/${other.projectSlug}/evolution`)).json as EvolutionOverview;
  assert.equal((await call('GET', `/api/projects/${slug}/compare?from=${oldest.id}&to=${ov.versions[0].id}`)).status, 404);
  assert.equal((await call('POST', `/api/projects/${slug}/baselines`, { snapshotId: ov.versions[0].id, kind: 'published' })).status, 404);
});

test('solicitação de evolução: marco publicado, divergência detectada, missão de evolução criada; cancelamento propaga', async () => {
  let o = (await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview;
  const [newest, oldest] = o.versions;
  assert.equal((await call('POST', `/api/projects/${slug}/baselines`, { snapshotId: oldest.id, kind: 'published', notes: 'Em produção desde 2026-11' })).status, 200);
  o = (await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview;
  assert.equal(o.published!.snapshotId, oldest.id); assert.equal(o.defaultBaseId, o.published!.id); assert.equal(o.defaultDivergence.status, 'aligned');
  const devBase = o.baselines.find((b) => b.kind === 'imported' && b.snapshotId === newest.id)!;
  const r = await call('POST', `/api/projects/${slug}/evolution`, { title: 'Corrigir cálculo do frete', description: 'O frete aparece zerado para CEPs do Sul.', category: 'bug', priority: 'high', baseBaselineId: devBase.id, mode: 'economico' });
  assert.equal(r.status, 201); assert.equal(r.json.divergence.status, 'diverged'); assert.equal(r.json.divergence.added, 1);
  const m = (await call('GET', `/api/missions/${r.json.missionId}`)).json as MissionDetail;
  assert.equal(m.kind, 'evolution'); assert.equal(m.requestId, r.json.requestId); assert.ok(m.tasksList.some((t) => t.state === 'blocked'));
  assert.match(m.tasksList[0].description, /Atenção/);
  o = (await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview;
  assert.equal(o.requests[0].state, 'planned');
  assert.equal((await call('POST', `/api/evolution/${r.json.requestId}/action`, { action: 'cancel' })).status, 200);
  assert.equal(((await call('GET', `/api/missions/${r.json.missionId}`)).json as MissionDetail).state, 'cancelled');
  assert.equal(((await call('GET', `/api/projects/${slug}/evolution`)).json as EvolutionOverview).requests[0].state, 'cancelled');
  assert.equal((await call('POST', `/api/evolution/${r.json.requestId}/action`, { action: 'reject' })).status, 409);
});
