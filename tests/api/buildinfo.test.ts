import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readBuildInfo } from '../../api/buildinfo.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
const sha = 'a'.repeat(40);

test('build: commit de pacote git archive (export-subst), de .git (ref solta e packed) e desconhecido', () => {
  const a = path.join(work, 'archive'); mkdirSync(a); writeFileSync(path.join(a, 'VERSION_COMMIT'), `${sha} 2026-12-01T10:00:00-03:00\n`);
  assert.deepEqual(readBuildInfo(a), { commit: sha, committedAt: '2026-12-01T10:00:00-03:00', source: 'archive' });
  const g = path.join(work, 'git'); mkdirSync(path.join(g, '.git/refs/heads'), { recursive: true });
  writeFileSync(path.join(g, 'VERSION_COMMIT'), '$Format:%H %cI$\n'); writeFileSync(path.join(g, '.git/HEAD'), 'ref: refs/heads/main\n'); writeFileSync(path.join(g, '.git/refs/heads/main'), `${'b'.repeat(40)}\n`);
  assert.equal(readBuildInfo(g).commit, 'b'.repeat(40));
  const p = path.join(work, 'packed'); mkdirSync(path.join(p, '.git'), { recursive: true });
  writeFileSync(path.join(p, '.git/HEAD'), 'ref: refs/heads/main\n'); writeFileSync(path.join(p, '.git/packed-refs'), `# pack-refs\n${'c'.repeat(40)} refs/heads/main\n`);
  assert.equal(readBuildInfo(p).commit, 'c'.repeat(40));
  const bad = path.join(work, 'bad'); mkdirSync(path.join(bad, '.git'), { recursive: true }); writeFileSync(path.join(bad, '.git/HEAD'), 'ref: refs/../../etc/passwd\n');
  assert.equal(readBuildInfo(bad).source, 'unknown', 'ref com .. recusada');
  assert.equal(readBuildInfo(path.join(work, 'nada')).source, 'unknown');
});

test('repositório real: commit lido do .git local', () => {
  const r = readBuildInfo(path.resolve(import.meta.dirname, '../..'));
  assert.match(r.commit ?? '', /^[0-9a-f]{40}$/);
});
