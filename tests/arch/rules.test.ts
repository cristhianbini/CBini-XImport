import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
function sources(dir: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  for (const n of readdirSync(path.join(ROOT, dir))) {
    const rel = `${dir}/${n}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) out.push(...sources(rel));
    else if (n.endsWith('.ts')) out.push({ file: rel, text: readFileSync(path.join(ROOT, rel), 'utf8') });
  }
  return out;
}
const prod = ['safe', 'scan', 'db', 'jobs', 'engine', 'freevalue', 'adapt'].flatMap(sources); // núcleo: zero dependências externas
const infra = ['api', 'scripts'].flatMap(sources);                  // api: dependências aprovadas (fastify, jose, zod)
const ui = ['app/src'].flatMap(sources);                           // spa: react, vite, tailwind, lucide (aprovado)

const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const allowedInfra = ['fastify', 'fastify/.*', '@fastify/.*', 'jose', 'zod'];
const allowedUi = ['react', 'react-dom', 'lucide-react', 'clsx', 'tailwind-merge', '@radix-ui/', '@vitejs/plugin-react', 'tailwindcss', '@tailwindcss/'];

test('NENHUM módulo do núcleo (safe/scan/db/jobs) executa código dinâmico ou processos', () => {
  const forbidden: [RegExp, string][] = [
    [/\bchild_process\b/, 'child_process'], [/\beval\s*\(/, 'eval'], [/\bnew\s+Function\b/, 'new Function'],
    [/node:vm\b/, 'vm'], [/\bworker_threads\b/, 'worker_threads'], [/\bimport\s*\(/, 'import() dinâmico'], [/\brequire\s*\(/, 'require'],
    [/\bprocess\.binding\b/, 'process.binding'], [/\bexecSync|spawnSync|execFile|\bspawn\s*\(/, 'spawn/exec'],
  ];
  for (const s of prod) for (const [re, label] of forbidden) assert.ok(!re.test(strip(s.text)), `${s.file}: uso proibido de ${label}`);
});

test('core não tem dependências externas — somente node: e módulos relativos', () => {
  for (const s of prod) for (const m of strip(s.text).matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    assert.ok(m[1].startsWith('node:') || m[1].startsWith('.'), `${s.file}: dependência externa ${m[1]}`);
  }
});

test('api/ usa SOMENTE dependências da lista aprovada (D8)', () => {
  for (const s of infra) for (const m of strip(s.text).matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    const spec = m[1];
    if (spec.startsWith('node:') || spec.startsWith('.') || spec.startsWith('/')) continue;
    assert.ok(allowedInfra.some((a) => spec === a || spec.startsWith(a.replace(/\/.*$/, '/'))), `${s.file}: dependência não aprovada ${spec}`);
  }
});

test('núcleo não tem acesso direto à rede: apenas safe/net.ts', () => {
  for (const s of prod.filter((x) => x.file !== 'safe/net.ts')) assert.ok(!/node:(http|https|net|dns|tls)\b|\bfetch\s*\(/.test(strip(s.text)), s.file);
});

test('scan/ continua offline em 0.2 (sem dependência de rede)', () => {
  for (const s of sources('scan')) {
    for (const re of [/node:(http|https|http2|net|dns|tls|dgram)\b/, /\bfetch\s*\(/, /\bXMLHttpRequest\b/, /new\s+WebSocket\b/]) assert.ok(!re.test(strip(s.text)), `${s.file}: acesso à rede (${re})`);
  }
});

test('app/src (frontend) usa SOMENTE dependências da lista aprovada', () => {
  for (const s of ui) for (const m of strip(s.text).matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    const spec = m[1];
    if (spec.startsWith('node:') || spec.startsWith('.') || spec.startsWith('/')) continue;
    assert.ok(allowedUi.some((a) => spec === a || spec.startsWith(`${a}/`)), `${s.file}: dependência não aprovada ${spec}`);
  }
});

test('nenhum módulo grava nada por caminho absoluto fora de data/', () => {
  for (const s of prod) assert.ok(!/['"`]\/(etc|var|usr|root|home|proc|sys)\b/.test(strip(s.text)), s.file);
});

test('api/ NUNCA serve arquivos do snapshot importado (mesma origem do painel = XSS)', () => {
  for (const s of infra) {
    const t = strip(s.text);
    assert.ok(!/\/file\/\*|sendFile\([^)]*tree/.test(t), `${s.file}: rota que expõe arquivos do snapshot`);
  }
});

test('api/contract.ts contém somente tipos (compartilhado com o frontend sem código de servidor)', () => {
  const t = strip(readFileSync(path.join(ROOT, 'api/contract.ts'), 'utf8'));
  assert.ok(!/^\s*export\s+(const|function|class|let|var|default)\b/m.test(t), 'contrato com código executável');
  for (const m of t.matchAll(/^\s*import\s+(?!type\b)/gm)) assert.fail(`import não-type no contrato: ${m[0]}`);
});

test('sandbox: processos SOMENTE em sandbox/podman.ts; sem dependências externas; a API nunca executa nem importa o executor', () => {
  for (const s of sources('sandbox')) {
    for (const m of strip(s.text).matchAll(/from\s+['"]([^'"]+)['"]/g)) assert.ok(m[1].startsWith('node:') || m[1].startsWith('.'), `${s.file}: dependência externa ${m[1]}`);
    // Template strings são removidas: as sondas do autoteste (sandbox/selftest.ts) rodam DENTRO do contêiner.
    if (s.file !== 'sandbox/podman.ts') assert.ok(!/child_process|\bspawn\s*\(|\bexec(File)?(Sync)?\s*\(/.test(strip(s.text).replace(/`[\s\S]*?`/g, '``')), `${s.file}: criação de processo fora do backend`);
    assert.ok(!/docker\.sock|podman\.sock/.test(strip(s.text).replace(/FORBIDDEN_PATH = .*$/m, '').replace(/`[\s\S]*?`/g, '``')), `${s.file}: referência a socket de contêiner`);
  }
  for (const s of sources('api')) {
    assert.ok(!/child_process/.test(strip(s.text)), `${s.file}: a API não cria processos`);
    assert.ok(!/sandbox\/(podman|runner)\.ts/.test(strip(s.text)), `${s.file}: a API não importa o executor`);
  }
});
