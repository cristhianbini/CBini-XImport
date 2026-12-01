import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanProject } from '../../scan/index.ts';
import type { ScanFile } from '../../scan/index.ts';
import { scanDirectory } from '../../scan/index.ts';
import { FIXTURE, FAKE_ANON_JWT, FAKE_SERVICE_JWT } from '../helpers/fixture.ts';

const mem = (files: Record<string, string>): ScanFile[] => Object.entries(files).map(([p, t]) => ({ path: p, size: Buffer.byteLength(t), read: async () => Buffer.from(t) }));
const pkg = (deps: Record<string, string>, extra: Record<string, unknown> = {}) => JSON.stringify({ name: 'x', dependencies: deps, ...extra });

test('arquitetura: fixture Lovable (Vite + React + #root) é SPA observada, com evidências', async () => {
  const r = await scanProject(await scanDirectory(FIXTURE));
  assert.equal(r.architecture!.rendering, 'spa');
  assert.equal(r.architecture!.renderingBasis, 'observed');
  const spa = r.architecture!.detections.find((d) => d.id === 'vite-spa')!;
  assert.ok(spa.evidence.some((e) => e.file === 'index.html'));
  assert.ok(r.architecture!.detections.some((d) => d.id === 'supabase-edge'));
  assert.ok(r.architecture!.detections.some((d) => d.id === 'ext-gateway-de-ia-da-lovable'));
  assert.ok(r.diagnostic.capabilities.find((c) => c.id === 'frontend')!.label.includes('SPA'));
});

test('arquitetura: React + Vite NÃO é presumido SPA quando há TanStack Start (híbrida, exige servidor)', async () => {
  const r = await scanProject(mem({
    'package.json': pkg({ react: '19.0.0', vite: '7.0.0', '@tanstack/react-start': '1.0.0' }),
    'index.html': '<div id="root"></div>', 'src/main.tsx': 'createRoot(document.getElementById("root"))',
  }));
  assert.equal(r.architecture!.rendering, 'hybrid');
  assert.notEqual(r.architecture!.renderingBasis, 'observed');
  const fe = r.diagnostic.capabilities.find((c) => c.id === 'frontend')!;
  assert.equal(fe.state, 'adaptation');
  assert.match(fe.summary, /servidor/);
});

test('arquitetura: Next.js com output export = SSG; Nuxt ssr:false = SPA; monorepo, Workers, filas, webhooks e pagamentos', async () => {
  const next = await scanProject(mem({ 'package.json': pkg({ next: '15.0.0', react: '19.0.0' }), 'next.config.mjs': "export default { output: 'export' }" }));
  assert.equal(next.architecture!.rendering, 'ssg');
  const nuxt = await scanProject(mem({ 'package.json': pkg({ nuxt: '3.0.0' }), 'nuxt.config.ts': 'export default defineNuxtConfig({ ssr: false })' }));
  assert.equal(nuxt.architecture!.rendering, 'spa');
  const mono = await scanProject(mem({
    'package.json': JSON.stringify({ name: 'm', workspaces: ['apps/*'] }), 'pnpm-workspace.yaml': 'packages:\n  - apps/*',
    'apps/api/package.json': pkg({ hono: '4.0.0', bullmq: '5.0.0', stripe: '16.0.0', '@cloudflare/workers-types': '4.0.0' }),
    'apps/api/wrangler.toml': 'name = "api"',
    'apps/api/src/webhook.ts': 'const ev = stripe.webhooks.constructEvent(body, sig, s);',
  }));
  const ids = mono.architecture!.detections.map((d) => d.id);
  for (const id of ['monorepo', 'cf-workers', 'jobs', 'webhooks', 'pay-stripe', 'api-server']) assert.ok(ids.includes(id), `${id} ausente: ${ids}`);
  assert.ok(mono.technologies!.some((t) => t.id === 'stripe' && t.category === 'payments'));
});

test('inventário de tecnologias: versão, categoria, portabilidade e uso real por importação', async () => {
  const r = await scanProject(await scanDirectory(FIXTURE));
  const t = new Map(r.technologies!.map((x) => [x.id, x]));
  assert.equal(t.get('react')!.portability, 'portable');
  assert.ok(t.get('react')!.usedInFiles >= 1);
  assert.equal(t.get('supabase-js')!.portability, 'replace');
  assert.ok(t.get('postgresql')!.components >= 1);
  assert.ok(r.stats.languageBytes!.typescript > 0);
});

test('credenciais: anon = pública; service_role = token administrativo; placeholder = exemplo; .env.example = info', async () => {
  const r = await scanProject(mem({
    'src/a.ts': `const anon = '${FAKE_ANON_JWT}';\nconst admin = '${FAKE_SERVICE_JWT}';\nconst k = 'sk_live_xxxxxxxxxxxxxxxxxxxxxxxx';\nconst pk = 'pk_live_${'A1b2C3d4'.repeat(3)}';`,
  }), { sensitive: [{ path: '.env.example', kind: 'env', names: ['VITE_SUPABASE_URL', 'STRIPE_SECRET_KEY'], withValue: ['STRIPE_SECRET_KEY'] }] });
  const by = (code: string) => r.findings.find((f) => f.code === code);
  assert.equal(by('secret.supabase_anon_key')!.credentialClass, 'public_key');
  assert.equal(by('secret.supabase_service_role')!.credentialClass, 'admin_token');
  assert.equal(by('secret.stripe_live_key.example')!.credentialClass, 'example');
  assert.equal(by('secret.stripe_live_key.example')!.severity, 'info');
  assert.equal(by('secret.stripe_publishable')!.credentialClass, 'public_key');
  assert.equal(by('env.example_file')!.severity, 'info');
  assert.ok(!r.findings.some((f) => f.code === 'env.dotenv_committed'), '.env.example não é tratado como .env real');
  const env = new Map(r.env.map((e) => [e.name, e]));
  assert.equal(env.get('STRIPE_SECRET_KEY')!.classification, 'server_secret');
  assert.equal(env.get('STRIPE_SECRET_KEY')!.exampleOnly, true);
  assert.equal(env.get('VITE_SUPABASE_URL')!.classification, 'public_client');
});

test('segredos: ausência de achados NÃO é apresentada como projeto seguro', async () => {
  const r = await scanProject(mem({ 'package.json': pkg({ react: '19.0.0' }), 'src/x.ts': 'export const a = 1;' }));
  const s = r.diagnostic.capabilities.find((c) => c.id === 'secrets')!;
  assert.match(s.summary, /NÃO comprova/);
  assert.ok(r.diagnostic.limitations.some((l) => /não significa que o projeto esteja seguro/.test(l)));
});

test('hosts externos: subdomínio de projeto Supabase é mascarado', async () => {
  const r = await scanProject(mem({ 'src/a.ts': "fetch('https://abcdefghijklmnopqrst.supabase.co/rest/v1/x'); fetch('https://api.stripe.com/v1/charges');" }));
  const hosts = r.architecture!.externalHosts.map((h) => h.host);
  assert.ok(hosts.includes('*.supabase.co') && hosts.includes('api.stripe.com'));
  assert.ok(!hosts.some((h) => h.startsWith('abcdefghij')));
});

// ---- Regressões da homologação 0.3.0 (Missão 005) ----

test('versões: stack e inventário usam a MESMA declaração canônica (React Hook Form)', async () => {
  const r = await scanProject(mem({
    'package.json': JSON.stringify({ name: 'x', dependencies: { '@hookform/resolvers': '3.3.0', 'react-hook-form': '7.50.0' } }),
    'packages/legacy/package.json': JSON.stringify({ name: 'l', devDependencies: { 'react-hook-form': '7.0.0' } }),
  }));
  const fromStack = r.stack.frameworks.find((f) => f.name === 'React Hook Form')!.version;
  const tech = r.technologies!.find((t) => t.id === 'rhf')!;
  assert.equal(fromStack, '7.50.0'); assert.equal(tech.version, '7.50.0');
  assert.deepEqual(tech.versions!.map((v) => v.package), ['@hookform/resolvers', 'react-hook-form']);
});

test('versões: SDKs distintos (Stripe) não são agregados numa versão só', async () => {
  const r = await scanProject(mem({ 'package.json': pkg({ '@stripe/stripe-js': '4.1.0', stripe: '16.2.0' }) }));
  const t = r.technologies!.find((x) => x.id === 'stripe')!;
  assert.equal(t.version, '16.2.0');
  assert.deepEqual(t.versions, [{ package: '@stripe/stripe-js', version: '4.1.0' }, { package: 'stripe', version: '16.2.0' }]);
});

test('detecções: confiança alta exige evidência (Nitro via pacote "nitro")', async () => {
  const r = await scanProject(mem({ 'package.json': pkg({ nitro: '3.0.0', react: '19.0.0' }) }));
  const n = r.architecture!.detections.find((d) => d.id === 'nitro')!;
  assert.ok(n.evidence.length > 0);
  for (const d of r.architecture!.detections) if (d.confidence === 'high') assert.ok(d.evidence.length > 0, d.id);
});

test('plano: fases sequenciais com fases omitidas explicadas; sem Supabase não há tarefa de Supabase', async () => {
  const r = await scanProject(mem({ 'package.json': pkg({ react: '19.0.0', vite: '7.0.0' }), 'index.html': '<div id="root"></div>', 'src/main.tsx': 'createRoot(x)' }));
  const phases = [...new Set(r.plan.map((s) => s.phase))];
  assert.deepEqual(phases, phases.map((_, i) => i + 1), `fases com saltos: ${phases}`);
  assert.ok(!r.plan.some((s) => /supabase/i.test(s.title + s.description)), 'tarefa de Supabase em projeto sem Supabase');
  assert.ok(r.planNotes!.some((n) => /Runtime de servidor: não aplicável/.test(n)));
  assert.ok(r.planNotes!.some((n) => /Migração de dados: não aplicável/.test(n)));
});

test('plano: projeto híbrido recebe fase explícita de runtime de servidor e validação SSR', async () => {
  const r = await scanProject(mem({ 'package.json': pkg({ react: '19.0.0', vite: '7.0.0', '@tanstack/react-start': '1.0.0' }) }));
  const rt = r.plan.filter((s) => s.phaseTitle === 'Runtime de servidor').map((s) => s.title);
  assert.ok(rt.includes('Definir o runtime de produção') && rt.includes('Validar SSR no sandbox'), rt.join(','));
});

test('plano: arquivos .sql avulsos não são contados como migrations; SQL de testes é ignorado', async () => {
  const r = await scanProject(mem({
    'package.json': pkg({ '@supabase/supabase-js': '2.0.0' }),
    'supabase/migrations/001_init.sql': 'create table a (id int); alter table a enable row level security;',
    'supabase/seed.sql': 'insert into a values (1);',
    'tests/fixtures/x.sql': 'create table fake_test_table (id int);',
    'src/a.ts': "supabase.from('a').select()",
  }));
  assert.equal(r.supabase.sql.migrationFiles, 1);
  assert.ok(!r.supabase.sql.tables.includes('fake_test_table'));
  const step = r.plan.find((s) => s.title === 'Aplicar migrations em staging')!;
  assert.match(step.description, /Aplicar 1 migration\(s\)/);
  assert.match(step.description, /Outros 1 arquivo\(s\) \.sql/);
});

test('integrações e hosts presentes só em testes/fixtures não são tratados como reais', async () => {
  const r = await scanProject(mem({ 'package.json': pkg({ react: '19.0.0' }), 'tests/pay.test.ts': "fetch('https://api.stripe.com/v1/x')", 'src/__mocks__/m.ts': "fetch('https://api.openai.com/v1')" }));
  assert.ok(!r.architecture!.detections.some((d) => d.id === 'pay-stripe' || d.id === 'ext-openai'));
  assert.equal(r.architecture!.externalHosts.length, 0);
});
