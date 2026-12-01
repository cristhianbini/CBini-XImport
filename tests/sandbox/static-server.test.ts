/** Servidor estático da aplicação implantada (código do XImport) contra um site SINTÉTICO. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';

const ROOT = `/tmp/opencode/ximport-test-static-${process.pid}`;
const SITE = path.join(ROOT, 'site');
let child: ChildProcess; let base = '';

const freePort = () => new Promise<number>((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });

before(async () => {
  await mkdir(path.join(SITE, 'assets'), { recursive: true });
  await writeFile(path.join(SITE, 'index.html'), '<html><body>spa</body></html>');
  await writeFile(path.join(SITE, 'assets/app.js'), 'console.log(1)');
  await writeFile(path.join(ROOT, 'segredo.txt'), 'NAO');
  await symlink(path.join(ROOT, 'segredo.txt'), path.join(SITE, 'link.txt'));
  const port = await freePort();
  child = spawn(process.execPath, [path.resolve(import.meta.dirname, '../../sandbox/static-server.mjs')], { env: { SITE_DIR: SITE, PORT: String(port), XIMPORT_ARTIFACT: 'f'.repeat(64), PATH: process.env.PATH }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((r) => child.stdout!.once('data', () => r()));
  base = `http://127.0.0.1:${port}`;
});
after(async () => { child?.kill(); await rm(ROOT, { recursive: true, force: true }); });

test('health informa o artefato servido', async () => {
  const r = await fetch(`${base}/__ximport/health`);
  assert.deepEqual(await r.json(), { ok: true, artifact: 'f'.repeat(64) });
});

test('arquivos, tipo, cabeçalhos de segurança e fallback de SPA', async () => {
  const js = await fetch(`${base}/assets/app.js`);
  assert.equal(js.status, 200); assert.match(js.headers.get('content-type')!, /javascript/); assert.equal(js.headers.get('x-content-type-options'), 'nosniff');
  assert.match(js.headers.get('content-security-policy')!, /connect-src 'self'/);
  const route = await fetch(`${base}/pedidos/42`);
  assert.equal(route.status, 200); assert.match(await route.text(), /spa/);
  assert.equal((await fetch(`${base}/assets/nao-existe.js`)).status, 404);
  assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
});

test('travessia e links simbólicos para fora do site são recusados', async () => {
  for (const p of ['/../segredo.txt', '/%2e%2e/segredo.txt', '/link.txt', '/..%2fsegredo.txt']) {
    const r = await fetch(`${base}${p}`);
    assert.ok(!(await r.text()).includes('NAO'), p);
  }
});
