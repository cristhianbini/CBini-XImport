import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseGithubUrl, isPublicIp, safeGetStream, downloadToFile, githubArchiveUrl, SafeError } from '../../safe/index.ts';
import type { RequestFn, ResolveFn, HttpRequestArgs } from '../../safe/index.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const work = await makeTmp();
after(() => cleanTmp(work));

const codeOf = (code: string) => (e: unknown) => e instanceof SafeError && e.code === code;

test('parseGithubUrl aceita formatos legítimos', () => {
  assert.deepEqual(parseGithubUrl('https://github.com/cbini/app'), { owner: 'cbini', repo: 'app', ref: null });
  assert.deepEqual(parseGithubUrl('https://github.com/cbini/app.git'), { owner: 'cbini', repo: 'app', ref: null });
  assert.deepEqual(parseGithubUrl('https://github.com/cbini/app/'), { owner: 'cbini', repo: 'app', ref: null });
  assert.deepEqual(parseGithubUrl('https://github.com/cbini/app/tree/feature/x-1'), { owner: 'cbini', repo: 'app', ref: 'feature/x-1' });
});

for (const bad of [
  'http://github.com/a/b', 'ftp://github.com/a/b', 'file:///etc/passwd', 'javascript:alert(1)',
  'https://evil.com/a/b', 'https://github.com.evil.com/a/b', 'https://evilgithub.com/a/b', 'https://www.github.com/a/b',
  'https://user:pw@github.com/a/b', 'https://github.com:8443/a/b', 'https://github.com/a/b?x=1', 'https://github.com/a/b#frag',
  'https://127.0.0.1/a/b', 'https://[::1]/a/b', 'https://169.254.169.254/latest/meta-data', 'https://github.com/a',
  'https://github.com/a/b/blob/main/x', 'https://github.com/a/b/tree/../../x', 'https://github.com/-bad-/b', 'https://github.com/a/..',
  'https://github.com/a/b c', 'não é url', '', 'https://github.com/a/b/tree/x%2F..%2Fy',
]) {
  test(`parseGithubUrl rejeita: ${JSON.stringify(bad)}`, () => assert.throws(() => parseGithubUrl(bad), (e) => e instanceof SafeError));
}

test('isPublicIp bloqueia faixas privadas, loopback, link-local, metadata e reservadas', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '224.0.0.1', '255.255.255.255', '198.18.0.1', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1',
    '::ffff:7f00:1', '64:ff9b::7f00:1', '2001:db8::1', '2002:7f00:1::', 'ff02::1', 'fec0::1', 'garbage', '1.2.3', '1.2.3.4%eth0']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
});
test('isPublicIp aceita endereços públicos', () => {
  for (const ip of ['140.82.112.3', '8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450:4001::', '::ffff:8.8.8.8']) {
    assert.equal(isPublicIp(ip), true, ip);
  }
  assert.equal(isPublicIp('172.32.0.1'), true);
  assert.equal(isPublicIp('11.0.0.1'), true);
});

function resp(status: number, headers: Record<string, string> = {}, body: Buffer | string = ''): ReturnType<RequestFn> {
  return Promise.resolve({ status, headers, body: Readable.from([Buffer.from(body)]) });
}
const pub: ResolveFn = async () => [{ address: '140.82.112.3', family: 4 }];

test('hosts fora da lista são recusados antes de qualquer resolução DNS', async () => {
  let resolved = 0;
  await assert.rejects(safeGetStream('https://evil.com/x', { resolve: async () => { resolved++; return [{ address: '8.8.8.8', family: 4 }]; }, request: () => resp(200) }), codeOf('URL_NOT_ALLOWED'));
  assert.equal(resolved, 0);
});

test('host que resolve para IP privado é bloqueado (e nenhuma requisição é feita)', async () => {
  let requests = 0;
  await assert.rejects(safeGetStream('https://github.com/a/b/archive/HEAD.zip', {
    resolve: async () => [{ address: '10.0.0.5', family: 4 }], request: () => { requests++; return resp(200); },
  }), codeOf('NET_BLOCKED_ADDRESS'));
  assert.equal(requests, 0);
});

test('resposta DNS mista (pública + privada) é bloqueada por inteiro', async () => {
  await assert.rejects(safeGetStream('https://github.com/x', {
    resolve: async () => [{ address: '140.82.112.3', family: 4 }, { address: '127.0.0.1', family: 4 }], request: () => resp(200),
  }), codeOf('NET_BLOCKED_ADDRESS'));
});

test('DNS rebinding: a conexão usa o IP validado; não há segunda resolução na mesma requisição', async () => {
  let calls = 0; const seen: HttpRequestArgs[] = [];
  const rebinding: ResolveFn = async () => (++calls === 1 ? [{ address: '140.82.112.3', family: 4 }] : [{ address: '127.0.0.1', family: 4 }]);
  const { response } = await safeGetStream('https://github.com/a/b', { resolve: rebinding, request: (a) => { seen.push(a); return resp(200); } });
  response.body.destroy();
  assert.equal(calls, 1);
  assert.equal(seen[0].address, '140.82.112.3');
  assert.equal(seen[0].url.hostname, 'github.com');
});

test('DNS rebinding em redirecionamento: o novo host é revalidado e bloqueado', async () => {
  const resolve: ResolveFn = async (h) => (h === 'github.com' ? [{ address: '140.82.112.3', family: 4 }] : [{ address: '192.168.0.9', family: 4 }]);
  await assert.rejects(safeGetStream('https://github.com/a/b', {
    resolve, request: (a) => (a.url.hostname === 'github.com' ? resp(302, { location: 'https://codeload.github.com/a/b.zip' }) : resp(200)),
  }), codeOf('NET_BLOCKED_ADDRESS'));
});

test('redirecionamento para host não autorizado, http ou esquema estranho é recusado', async () => {
  for (const loc of ['https://evil.com/x', 'http://github.com/x', 'file:///etc/passwd', 'https://169.254.169.254/', 'https://github.com:444/x', 'https://u:p@github.com/x']) {
    await assert.rejects(safeGetStream('https://github.com/a', { resolve: pub, request: () => resp(302, { location: loc }) }), (e) => e instanceof SafeError, loc);
  }
});

test('redirecionamento legítimo github.com -> codeload.github.com funciona; excesso é bloqueado', async () => {
  const hosts: string[] = [];
  const r = await safeGetStream('https://github.com/a/b/archive/HEAD.zip', {
    resolve: pub, request: (a) => { hosts.push(a.url.hostname); return a.url.hostname === 'github.com' ? resp(302, { location: 'https://codeload.github.com/a/b/legacy.zip/HEAD' }) : resp(200); },
  });
  r.response.body.destroy();
  assert.deepEqual(hosts, ['github.com', 'codeload.github.com']);
  await assert.rejects(safeGetStream('https://github.com/a', { resolve: pub, request: () => resp(302, { location: 'https://github.com/a' }) }), codeOf('NET_REDIRECT'));
});

test('nenhum cabeçalho de autenticação é enviado (somente GitHub público)', async () => {
  let headers: Record<string, string> = {};
  const r = await safeGetStream('https://github.com/a', { resolve: pub, request: (a) => { headers = a.headers; return resp(200); } });
  r.response.body.destroy();
  assert.ok(!Object.keys(headers).some((h) => /^(authorization|cookie|proxy-authorization)$/i.test(h)));
});

test('download: grava, calcula SHA-256 e respeita limite real de bytes (sem confiar em Content-Length)', async () => {
  const ok = path.join(work, 'ok.zip');
  const r = await downloadToFile('https://github.com/a/b', ok, 100, { resolve: pub, request: () => resp(200, {}, 'conteudo') });
  assert.equal(r.bytes, 8);
  assert.equal(await readFile(ok, 'utf8'), 'conteudo');

  const big = path.join(work, 'big.zip');
  await assert.rejects(downloadToFile('https://github.com/a/b', big, 10, { resolve: pub, request: () => resp(200, {}, 'x'.repeat(50)) }), codeOf('LIMIT_ARCHIVE_SIZE'));
  await assert.rejects(readFile(big), 'arquivo parcial removido');
  await assert.rejects(downloadToFile('https://github.com/a/b', path.join(work, 'cl.zip'), 10, { resolve: pub, request: () => resp(200, { 'content-length': '999999' }, 'x') }), codeOf('LIMIT_ARCHIVE_SIZE'));
});

test('download: 404 e outros status geram erros sem vazar detalhes', async () => {
  await assert.rejects(downloadToFile('https://github.com/a/b', path.join(work, 'n.zip'), 10, { resolve: pub, request: () => resp(404) }), codeOf('NET_HTTP'));
  await assert.rejects(downloadToFile('https://github.com/a/b', path.join(work, 'n2.zip'), 10, { resolve: pub, request: () => resp(500) }), codeOf('NET_HTTP'));
});

test('URL do arquivo ZIP é montada apenas a partir de campos validados', () => {
  assert.equal(githubArchiveUrl({ owner: 'a', repo: 'b', ref: null }), 'https://github.com/a/b/archive/HEAD.zip');
  assert.equal(githubArchiveUrl({ owner: 'a', repo: 'b', ref: 'v1.0' }), 'https://github.com/a/b/archive/v1.0.zip');
});
