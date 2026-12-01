import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, mkdir, chmod, stat, link, symlink, access } from 'node:fs/promises';
import path from 'node:path';
import { promoteSnapshot, verifySnapshot, createWorkcopy, extractZip, SafeError, computeStorage } from '../../safe/index.ts';
import { buildZip } from '../helpers/zipbuilder.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
let n = 0;

async function snap(files: Record<string, string>) {
  const id = ++n;
  const zip = path.join(work, `s${id}.zip`);
  await writeFile(zip, buildZip(Object.entries(files).map(([name, data]) => ({ name, data }))));
  const tmp = path.join(work, 'tmp', `t${id}`);
  const r = await extractZip(zip, tmp);
  return promoteSnapshot(tmp, path.join(work, 'snapshots'), r.files);
}

test('snapshot é endereçado por conteúdo, somente leitura e verificável', async () => {
  const s = await snap({ 'src/a.ts': 'a', 'b.txt': 'b' });
  assert.equal(s.reused, false);
  await verifySnapshot(s.dir);
  const f = path.join(s.dir, 'tree/src/a.ts');
  assert.equal((await stat(f)).mode & 0o222, 0, 'arquivo sem permissão de escrita');
  assert.equal((await stat(path.join(s.dir, 'tree/src'))).mode & 0o222, 0, 'diretório sem permissão de escrita');
  await assert.rejects(writeFile(f, 'hack'));
});

test('mesmo conteúdo reutiliza o snapshot (dedupe) e descarta o temporário', async () => {
  const a = await snap({ 'x.txt': 'same' });
  const b = await snap({ 'x.txt': 'same' });
  assert.equal(a.id, b.id);
  assert.equal(b.reused, true);
});

test('adulteração é detectada: conteúdo, arquivo extra, hardlink e symlink', async () => {
  const s = await snap({ 'a.txt': 'original', 'd/b.txt': 'b' });
  await chmod(path.join(s.dir, 'tree/a.txt'), 0o644); await chmod(s.dir, 0o755);
  await writeFile(path.join(s.dir, 'tree/a.txt'), 'alterado');
  await assert.rejects(verifySnapshot(s.dir), (e) => e instanceof SafeError && e.code === 'SNAPSHOT_TAMPERED');
  await writeFile(path.join(s.dir, 'tree/a.txt'), 'original');
  await verifySnapshot(s.dir);

  await chmod(path.join(s.dir, 'tree'), 0o755);
  await symlink('/etc/passwd', path.join(s.dir, 'tree/evil'));
  await assert.rejects(verifySnapshot(s.dir), (e) => e instanceof SafeError && e.code === 'ENTRY_SYMLINK');
  await (await import('node:fs/promises')).rm(path.join(s.dir, 'tree/evil'));

  await link(path.join(s.dir, 'tree/a.txt'), path.join(work, 'outside-link'));
  await assert.rejects(verifySnapshot(s.dir), (e) => e instanceof SafeError && e.code === 'ENTRY_HARDLINK');
});

test('cópia de trabalho é independente: editá-la não altera o snapshot', async () => {
  const s = await snap({ 'app/main.ts': 'v1', 'README.md': 'r' });
  const w = path.join(work, 'workcopies', 'p1');
  await createWorkcopy(s.dir, w);
  await writeFile(path.join(w, 'app/main.ts'), 'v2');
  await writeFile(path.join(w, 'novo.ts'), 'n');
  assert.equal(await readFile(path.join(s.dir, 'tree/app/main.ts'), 'utf8'), 'v1');
  await assert.rejects(access(path.join(s.dir, 'tree/novo.ts')));
  await verifySnapshot(s.dir);
  await assert.rejects(createWorkcopy(s.dir, w), (e) => e instanceof SafeError && e.code === 'DEST_NOT_EMPTY');
});

test('cota: separa limite lógico (configurado) de limite físico (volume) e usa o menor', async () => {
  await mkdir(path.join(work, 'q'), { recursive: true });
  const small = await computeStorage(path.join(work, 'q'), 1000, 400, 0);
  assert.equal(small.logicalRemainingBytes, 600);
  assert.equal(small.limitedBy, 'logical');
  assert.equal(small.effectiveRemainingBytes, 600);
  assert.ok(small.physicalTotalBytes > 0 && small.physicalFreeBytes > 0);

  const huge = await computeStorage(path.join(work, 'q'), 10 ** 18, 0, 0);
  assert.equal(huge.limitedBy, 'physical');
  assert.ok(huge.effectiveRemainingBytes <= huge.physicalFreeBytes);

  const over = await computeStorage(path.join(work, 'q'), 100, 500, 0);
  assert.equal(over.effectiveRemainingBytes, 0);
});
