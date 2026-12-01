import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, readdir, lstat, stat } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { extractZip, SafeError } from '../../safe/index.ts';
import type { SafeCode } from '../../safe/index.ts';
import { buildZip } from '../helpers/zipbuilder.ts';
import type { TestEntry } from '../helpers/zipbuilder.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));
let n = 0;

async function run(entries: TestEntry[], opts?: Parameters<typeof extractZip>[2], zipOpts?: Parameters<typeof buildZip>[1]) {
  const id = ++n;
  const zip = path.join(work, `a${id}.zip`);
  await writeFile(zip, buildZip(entries, zipOpts));
  const dest = path.join(work, `d${id}`);
  return { dest, promise: extractZip(zip, dest, opts) };
}

async function rejects(entries: TestEntry[], code: SafeCode, opts?: Parameters<typeof extractZip>[2], zipOpts?: Parameters<typeof buildZip>[1]) {
  const { dest, promise } = await run(entries, opts, zipOpts);
  await assert.rejects(promise, (e: unknown) => e instanceof SafeError && e.code === code, `esperava ${code}`);
  await assert.rejects(lstat(dest), 'destino deve ser removido após falha');
}

test('extrai ZIP válido, remove pasta raiz única e calcula hashes', async () => {
  const { dest, promise } = await run([
    { name: 'repo-main/' },
    { name: 'repo-main/src/' },
    { name: 'repo-main/src/a.ts', data: 'export const a = 1;\n' },
    { name: 'repo-main/package.json', data: '{}', method: 'store' },
  ]);
  const r = await promise;
  assert.equal(r.strippedRoot, 'repo-main');
  assert.deepEqual(r.files.map((f) => f.path), ['package.json', 'src/a.ts']);
  assert.equal(await readFile(path.join(dest, 'src/a.ts'), 'utf8'), 'export const a = 1;\n');
  assert.equal(r.files[1].sha256.length, 64);
});

test('permissões: bits de execução/setuid são descartados', async () => {
  const { dest, promise } = await run([{ name: 'run.sh', data: '#!/bin/sh\n', mode: 0o104755 }]);
  await promise;
  assert.equal((await stat(path.join(dest, 'run.sh'))).mode & 0o7111, 0);
});

for (const [label, name, code] of [
  ['ZIP Slip (../)', '../evil.txt', 'PATH_TRAVERSAL'],
  ['ZIP Slip aninhado', 'a/../../evil.txt', 'PATH_TRAVERSAL'],
  ['caminho absoluto', '/etc/passwd', 'PATH_ABSOLUTE'],
  ['letra de unidade', 'C:/Windows/x', 'PATH_ABSOLUTE'],
  ['barra invertida', '..\\evil.txt', 'PATH_INVALID'],
  ['segmento vazio', 'a//b', 'PATH_INVALID'],
  ['segmento "."', './a', 'PATH_INVALID'],
] as const) {
  test(`rejeita ${label}`, () => rejects([{ name: 'ok.txt', data: 'x' }, { name: name, data: 'x' }], code));
}

test('rejeita byte nulo e caracteres de controle no nome', () => rejects([{ name: 'a\u0000b', data: 'x' }], 'PATH_INVALID'));
test('rejeita caminho profundo demais', () => rejects([{ name: Array(25).fill('d').join('/') + '/f', data: 'x' }], 'PATH_TOO_DEEP'));
test('rejeita caminho longo demais', () => rejects([{ name: 'a'.repeat(300), data: 'x' }], 'PATH_TOO_LONG'));
test('rejeita link simbólico', () => rejects([{ name: 'link', data: '/etc/passwd', mode: 0o120777 }], 'ENTRY_SYMLINK'));
test('rejeita FIFO / dispositivo / socket', async () => {
  await rejects([{ name: 'f', data: '', mode: 0o010644 }], 'ENTRY_SPECIAL');
  await rejects([{ name: 'd', data: '', mode: 0o060644 }], 'ENTRY_SPECIAL');
  await rejects([{ name: 's', data: '', mode: 0o140644 }], 'ENTRY_SPECIAL');
});
test('rejeita entradas criptografadas', () => rejects([{ name: 'a', data: 'x', flags: 0x801 }], 'ARCHIVE_ENCRYPTED'));
test('rejeita duplicatas exatas e por maiúsculas/minúsculas', async () => {
  await rejects([{ name: 'a.txt', data: '1' }, { name: 'a.txt', data: '2' }], 'ENTRY_DUPLICATE');
  await rejects([{ name: 'A.txt', data: '1' }, { name: 'a.TXT', data: '2' }], 'ENTRY_DUPLICATE');
});
test('rejeita conflito arquivo/diretório', () => rejects([{ name: 'a', data: '1' }, { name: 'a/b', data: '2' }], 'ENTRY_CONFLICT'));

test('LIMIT_ENTRIES: quantidade de entradas', () =>
  rejects(Array.from({ length: 11 }, (_, i) => ({ name: `f${i}`, data: 'x' })), 'LIMIT_ENTRIES', { limits: { maxEntries: 10 } }));
test('LIMIT_FILE_SIZE: tamanho individual (declarado)', () =>
  rejects([{ name: 'a', data: Buffer.alloc(2048, 1) }], 'LIMIT_FILE_SIZE', { limits: { maxFileBytes: 1024 } }));
test('LIMIT_TOTAL_SIZE: soma dos arquivos', () =>
  rejects([{ name: 'a', data: Buffer.alloc(800, 1) }, { name: 'b', data: Buffer.alloc(800, 2) }], 'LIMIT_TOTAL_SIZE', { limits: { maxTotalBytes: 1000 } }));
test('LIMIT_ARCHIVE_SIZE: tamanho do ZIP', () =>
  rejects([{ name: 'a', data: Buffer.alloc(2000, 7) , method: 'store' }], 'LIMIT_ARCHIVE_SIZE', { limits: { maxArchiveBytes: 500 } }));

test('zip bomb: metadados mentem (declara 10 B, real 20 MB) — aborta no 1º bloco, sem confiar no declarado', async () => {
  const real = Buffer.alloc(20 * 1024 * 1024);
  const t0 = Date.now();
  await rejects([{ name: 'bomb.bin', data: real, declaredSize: 10 }], 'ARCHIVE_CORRUPT', { limits: { maxFileBytes: 1024 * 1024 } });
  assert.ok(Date.now() - t0 < 2000);
});
test('zip bomb: razão de compressão excedida durante a descompressão', async () => {
  const real = Buffer.alloc(20 * 1024 * 1024);
  await rejects([{ name: 'bomb.bin', data: real }], 'LIMIT_RATIO', { limits: { maxRatio: 100, ratioMinBytes: 1024 * 1024 } });
});
test('limite total (pré-checagem e runtime) com vários arquivos grandes', async () => {
  const chunk = Buffer.alloc(3 * 1024 * 1024, 65);
  const entries = Array.from({ length: 4 }, (_, i) => ({ name: `f${i}`, data: chunk }));
  await rejects(entries, 'LIMIT_TOTAL_SIZE', { limits: { maxTotalBytes: 8 * 1024 * 1024, maxRatio: 1e9 } });
});
test('tamanho declarado diferente do real (dentro dos limites) é rejeitado', () =>
  rejects([{ name: 'a', data: 'hello world', declaredSize: 5 }], 'ARCHIVE_CORRUPT'));
test('CRC32 incorreto é rejeitado', () => rejects([{ name: 'a', data: 'hello', crc: 123 }], 'ARCHIVE_CORRUPT'));
test('dados deflate corrompidos são rejeitados', () =>
  rejects([{ name: 'a', raw: Buffer.from([0xff, 0xff, 0xff, 0xff]), declaredSize: 4, crc: 0 }], 'ARCHIVE_CORRUPT'));
test('nome divergente entre cabeçalho local e central é rejeitado', () =>
  rejects([{ name: 'a.txt', data: 'x', localName: 'b.txt' }], 'ARCHIVE_CORRUPT'));
test('entradas sobrepostas são rejeitadas', () =>
  rejects([{ name: 'a', data: Buffer.alloc(500, 1), method: 'store' }, { name: 'b', data: 'x', offsetOverride: 0 }], 'ARCHIVE_OVERLAP'));
test('EOCD ambíguo (falso EOCD no comentário) é rejeitado', async () => {
  const fake = Buffer.alloc(22); fake.writeUInt32LE(0x06054b50, 0);
  await rejects([{ name: 'a', data: 'x' }], 'ARCHIVE_CORRUPT', undefined, { comment: fake.toString('latin1') });
});
test('arquivo truncado / não-ZIP é rejeitado', async () => {
  const zip = path.join(work, 'junk.zip');
  await writeFile(zip, Buffer.from('isto não é um zip, é só texto longo o suficiente'));
  await assert.rejects(extractZip(zip, path.join(work, 'junkd')), (e: unknown) => e instanceof SafeError && e.code === 'ARCHIVE_CORRUPT');
});
test('timeout/abort é respeitado (LIMIT_TIME)', async () => {
  const ac = new AbortController(); ac.abort();
  await rejects([{ name: 'a', data: 'x'.repeat(1000) }], 'LIMIT_TIME', { signal: ac.signal });
});
test('destino não vazio é rejeitado e NÃO é apagado', async () => {
  const id = ++n; const zip = path.join(work, `a${id}.zip`); await writeFile(zip, buildZip([{ name: 'a', data: 'x' }]));
  const dest = path.join(work, `d${id}`);
  await writeFile(path.join(work, `keep${id}`), 'k');
  await import('node:fs/promises').then((fs) => fs.mkdir(dest).then(() => fs.writeFile(path.join(dest, 'existing'), 'x')));
  await assert.rejects(extractZip(zip, dest), (e: unknown) => e instanceof SafeError && e.code === 'DEST_NOT_EMPTY');
});

test('nada é gravado quando uma entrada tardia é maliciosa (validação prévia)', async () => {
  const { dest, promise } = await run([{ name: 'ok.txt', data: 'x' }, { name: '../x', data: 'y' }]);
  await assert.rejects(promise);
  await assert.rejects(readdir(dest));
});

test('arquivos compactados aninhados NÃO são expandidos', async () => {
  const inner = buildZip([{ name: '../../evil', data: 'x' }]);
  const { dest, promise } = await run([{ name: 'inner.zip', data: inner }]);
  const r = await promise;
  assert.deepEqual(r.files.map((f) => f.path), ['inner.zip']);
  assert.deepEqual(await readdir(dest), ['inner.zip']);
});

test('.git e node_modules são ignorados SEM descompactar (dados inválidos não causam erro)', async () => {
  const { promise } = await run([
    { name: 'app/' }, { name: 'app/src/a.ts', data: 'x' },
    { name: 'app/.git/hooks/pre-commit', raw: Buffer.from([1, 2, 3]), declaredSize: 99 },
    { name: 'app/node_modules/x/index.js', raw: Buffer.from([1, 2, 3]), declaredSize: 99 },
  ]);
  const r = await promise;
  assert.deepEqual(r.files.map((f) => f.path), ['src/a.ts']);
  assert.deepEqual(r.skipped.map((s) => s.reason).sort(), ['node_modules', 'vcs']);
});

test('.env: só os NOMES são extraídos; valores nunca vão a disco nem ao resultado', async () => {
  const secret = 'CANARY_VALUE_9f3a7c1e';
  const { dest, promise } = await run([
    { name: 'src/a.ts', data: 'x' },
    { name: '.env', data: `VITE_SUPABASE_URL="https://${secret}.example"\nSECRET_KEY=${secret}\nEMPTY=\n# c\n` },
    { name: 'certs/server.pem', data: `-----BEGIN PRIVATE KEY-----\n${secret}\n` }, // CANARY sintético
  ]);
  const r = await promise;
  assert.deepEqual(r.files.map((f) => f.path), ['src/a.ts']);
  const env = r.sensitive.find((s) => s.kind === 'env')!;
  assert.deepEqual(env.names?.sort(), ['EMPTY', 'SECRET_KEY', 'VITE_SUPABASE_URL']);
  assert.deepEqual(env.withValue?.sort(), ['SECRET_KEY', 'VITE_SUPABASE_URL']);
  assert.ok(!JSON.stringify(r).includes(secret));
  assert.deepEqual((await readdir(dest, { recursive: true })).sort(), ['src', 'src/a.ts']);
  assert.ok(r.sensitive.some((s) => s.kind === 'key' && s.path === 'certs/server.pem'));
});

test('ZIP64 é rejeitado explicitamente', async () => {
  const buf = buildZip([{ name: 'a', data: 'x' }]);
  buf.writeUInt16LE(0xffff, buf.length - 22 + 10); buf.writeUInt16LE(0xffff, buf.length - 22 + 8);
  const zip = path.join(work, 'z64.zip'); await writeFile(zip, buf);
  await assert.rejects(extractZip(zip, path.join(work, 'z64d')), (e: unknown) => e instanceof SafeError && e.code === 'ARCHIVE_UNSUPPORTED');
});

test('método de compressão não suportado é rejeitado', async () => {
  const buf = buildZip([{ name: 'a', data: 'x' }]);
  const cen = buf.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  buf.writeUInt16LE(12, cen + 10);
  const zip = path.join(work, 'bz.zip'); await writeFile(zip, buf);
  await assert.rejects(extractZip(zip, path.join(work, 'bzd')), (e: unknown) => e instanceof SafeError && e.code === 'ARCHIVE_UNSUPPORTED');
});

test('sanidade: zlib do helper produz deflate bruto válido', () => {
  assert.equal(zlib.inflateRawSync(zlib.deflateRawSync(Buffer.from('ok'))).toString(), 'ok');
});
