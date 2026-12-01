import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
// Roda DEPOIS do build (o executor do XImport executa install → build → test).
test('build gerou dist/ sem o script da plataforma de origem', { skip: !existsSync('dist/index.html') && 'rode o build antes' }, () => {
  const html = readFileSync('dist/index.html', 'utf8');
  assert.ok(!html.includes('%APP_TITLE%'));
  assert.ok(!html.includes('gptengineer.js'), 'script da plataforma deveria ter sido removido na adaptação');
  assert.ok(JSON.parse(readFileSync('dist/build.json', 'utf8')).version);
});
