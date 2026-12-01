import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { buildApp } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import type { FreeValueStatus, WallResponse } from '../../api/contract.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
const dataDir = path.join(work, 'fv');
const cfg = loadConfig({ host: '127.0.0.1', port: 0, dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 's'), uploadsDir: path.join(dataDir, 'u'), appDir: path.join(dataDir, 'app') });
await mkdir(cfg.appDir, { recursive: true }); await writeFile(path.join(cfg.appDir, 'index.html'), '<!doctype html>');
const { app, close } = await buildApp(cfg);
after(() => close());
const call = async (method: 'GET' | 'POST', url: string, body?: unknown) => {
  const r = await app.inject({ method, url, payload: body === undefined ? undefined : JSON.stringify(body), headers: method === 'POST' ? { 'x-ximport-request': '1', 'content-type': 'application/json' } : {} });
  return { status: r.statusCode, json: JSON.parse(r.payload) };
};

test('FreeValue na instalação: id aleatório estável, sem licença, sem central, ativação indisponível sem chave pública', async () => {
  const a = (await call('GET', '/api/freevalue/status')).json as FreeValueStatus;
  assert.match(a.installationId, /^inst_[0-9a-f-]{36}$/);
  assert.equal(((await call('GET', '/api/freevalue/status')).json as FreeValueStatus).installationId, a.installationId, 'estável');
  assert.equal(a.license.state, 'not_activated'); assert.equal(a.licenseServer.available, false); assert.equal(a.publicKeys, 0);
  assert.match(a.version, /^\d+\.\d+\.\d+$/);
  assert.equal((await call('POST', '/api/freevalue/license', { token: 'CFVL1.qualquer.coisa' })).json.code, 'NO_PUBLIC_KEY');
  const h = (await call('POST', '/api/freevalue/homologation', { enabled: true })).json as FreeValueStatus;
  assert.equal(h.license.state, 'homologation'); assert.match(h.license.reason!, /não é uma licença/);
});

test('mural: vazio sem central (nada inventado); demonstração sempre marcada como sintética', async () => {
  const real = (await call('GET', '/api/freevalue/wall?view=top')).json as WallResponse;
  assert.equal(real.source, 'none'); assert.deepEqual(real.entries, []);
  const demo = (await call('GET', '/api/freevalue/wall?view=recent&demo=1')).json as WallResponse;
  assert.equal(demo.source, 'demo'); assert.ok(demo.entries.length > 0 && demo.entries.every((e) => e.synthetic));
});
