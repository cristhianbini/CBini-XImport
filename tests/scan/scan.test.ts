import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanProject, renderReport, redactSecrets, scanDirectory } from '../../scan/index.ts';
import type { ScanFile, SensitiveInput } from '../../scan/index.ts';
import { parseEnvNames } from '../../safe/index.ts';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { FIXTURE, CANARIES, LEAKY_SOURCE, FAKE_SERVICE_JWT } from '../helpers/fixture.ts';

const mem = (files: Record<string, string>): ScanFile[] => Object.entries(files).map(([p, t]) => ({ path: p, size: Buffer.byteLength(t), read: async () => Buffer.from(t) }));

async function scanFixture(extra: Record<string, string> = {}) {
  const all = (await scanDirectory(FIXTURE)).filter((f) => f.path !== '.env');
  const env = parseEnvNames(await readFile(path.join(FIXTURE, '.env')));
  const sensitive: SensitiveInput[] = [{ path: '.env', kind: 'env', names: env.names, withValue: env.withValue }];
  return scanProject([...all, ...mem(extra)], { sensitive });
}

test('identifica stack: React + Vite + TS + Tailwind + Supabase e sinais da Lovable', async () => {
  const r = await scanFixture();
  const names = r.stack.frameworks.map((f) => f.name);
  for (const n of ['React', 'Vite', 'TypeScript', 'Tailwind CSS', 'React Router', 'TanStack Query', 'Supabase JS', 'shadcn/ui', 'Deno (Supabase Edge Functions)']) assert.ok(names.includes(n), n);
  assert.equal(r.stack.buildTool, 'vite');
  assert.ok(r.stack.roles.frontend && r.stack.roles.backend);
  assert.ok(r.stack.roles.database.includes('supabase') && r.stack.roles.database.includes('postgresql'));
  assert.ok(r.stack.lovable.detected);
  assert.ok(r.stack.lovable.evidence.some((e) => e.includes('lovable-tagger')));
  assert.equal(r.deps.packageManager, 'npm');
  assert.equal(r.deps.lockInstallScriptPackages, 1);
});

test('inventário classifica arquivos por categoria', async () => {
  const r = await scanFixture();
  const cat = (p: string) => r.inventory.find((i) => i.path === p)?.category;
  assert.equal(cat('supabase/migrations/20240101000000_init.sql'), 'migration');
  assert.equal(cat('supabase/functions/ai-summarize/index.ts'), 'edge_function');
  assert.equal(cat('supabase/config.toml'), 'supabase_config');
  assert.equal(cat('src/pages/Tasks.tsx'), 'frontend');
  assert.equal(cat('package.json'), 'config');
  assert.equal(cat('package-lock.json'), 'lockfile');
  assert.equal(r.stats.files, r.inventory.length);
});

test('detecta dependências Supabase: auth, dados, storage, realtime, functions', async () => {
  const s = (await scanFixture()).supabase;
  assert.ok(s.detected && s.confidence === 'high');
  assert.deepEqual(s.auth.methods.filter((m) => ['signInWithPassword', 'signUp', 'signInWithOAuth', 'onAuthStateChange', 'signOut'].includes(m)).length, 5);
  assert.deepEqual(s.auth.oauthProviders, ['google']);
  assert.deepEqual(Object.keys(s.data.tables).sort(), ['profiles', 'tasks']);
  assert.deepEqual(s.data.rpcs, ['complete_task']);
  assert.deepEqual(s.storage.buckets, ['avatars']);
  assert.ok(s.realtime.used);
  assert.deepEqual(s.functions.names, ['ai-summarize', 'public-webhook']);
  assert.deepEqual(s.functions.invokedFromClient, ['ai-summarize']);
  assert.ok(s.functions.lovableAiGateway);
  assert.deepEqual(s.functions.noJwtVerification, ['public-webhook']);
  assert.ok(s.functions.remoteImports.includes('https://esm.sh') && s.functions.remoteImports.includes('npm:@supabase/supabase-js'));
  assert.ok(s.functions.envNames.includes('LOVABLE_API_KEY'));
  assert.ok(s.projectIdPresent);
  assert.equal(s.generatedClientFiles.length, 2);
});

test('analisa SQL: tabelas, RLS, policies, funções, triggers em auth.users, extensões, cron, buckets, realtime', async () => {
  const q = (await scanFixture()).supabase.sql;
  assert.deepEqual(q.tables, ['public.audit_notes', 'public.profiles', 'public.tasks', 'public.user_roles']);
  assert.equal(q.rlsTables.length, 3);
  assert.equal(q.policies.length, 4);
  assert.equal(q.storagePolicies, 1);
  assert.ok(q.securityDefiner.includes('public.has_role') && q.securityDefiner.includes('public.handle_new_user'));
  assert.ok(!q.securityDefiner.includes('public.complete_task'));
  assert.deepEqual(q.authTriggers, ['on_auth_user_created']);
  assert.deepEqual(q.extensions, ['pg_cron', 'pgcrypto']);
  assert.equal(q.cronJobs, 1);
  assert.deepEqual(q.storageBuckets, ['avatars']);
  assert.deepEqual(q.realtimeTables, ['public.tasks']);
  assert.ok(q.rolesModel);
  assert.ok(q.authUidRefs >= 4);
});

test('variáveis de ambiente: apenas nomes, origens e exposição ao cliente', async () => {
  const r = await scanFixture();
  const by = Object.fromEntries(r.env.map((e) => [e.name, e]));
  assert.ok(by.VITE_SUPABASE_URL.definedInDotenv && by.VITE_SUPABASE_URL.clientExposed && by.VITE_SUPABASE_URL.sources.includes('vite'));
  assert.ok(by.SUPABASE_SERVICE_ROLE_KEY.definedInDotenv && !by.SUPABASE_SERVICE_ROLE_KEY.clientExposed && by.SUPABASE_SERVICE_ROLE_KEY.sources.includes('deno'));
  assert.ok(by.VITE_APP_TITLE && !by.VITE_APP_TITLE.definedInDotenv);
  assert.ok(by.LOVABLE_API_KEY.sources.includes('deno'));
  assert.ok(!('MODE' in by));
  assert.ok(r.findings.some((f) => f.code === 'env.dotenv_committed' && f.severity === 'high'));
  assert.deepEqual(r.skippedSensitive, [{ path: '.env', kind: 'env' }]);
});

test('diagnóstico por capacidade e plano de migração coerentes', async () => {
  const r = await scanFixture();
  const cap = Object.fromEntries(r.diagnostic.capabilities.map((c) => [c.id, c]));
  assert.equal(cap.frontend.state, 'compatible');
  assert.equal(cap.auth.state, 'adaptation'); assert.equal(cap.auth.effort, 'L');
  assert.equal(cap.data.state, 'adaptation');
  assert.equal(cap.storage.state, 'adaptation');
  assert.equal(cap.realtime.state, 'adaptation');
  assert.equal(cap.functions.state, 'blocking');
  assert.equal(cap.extensions.state, 'adaptation');
  assert.equal(r.diagnostic.overall, 'blocking');
  assert.ok(r.diagnostic.limitations.length >= 4);
  const titles = r.plan.map((s) => s.title).join('|');
  for (const t of ['Revisar o relatório', 'Definir modalidade', 'Obter acesso controlado', 'Criar PostgreSQL de staging', 'Converter RLS', 'Implementar autenticação própria', 'Decidir provedor de IA', 'Publicação controlada']) assert.ok(titles.includes(t), t);
  assert.ok(r.plan.filter((s) => /migrar dados|Publicação|modalidade|acesso controlado/i.test(s.title)).every((s) => s.requiresApproval));
  assert.deepEqual([...r.plan.map((s) => s.phase)], [...r.plan.map((s) => s.phase)].sort((a, b) => a - b));
});

test('schema ausente do repositório => capacidade de dados "desconhecida"', async () => {
  const r = await scanProject(mem({
    'package.json': JSON.stringify({ dependencies: { '@supabase/supabase-js': '^2', react: '^18' }, devDependencies: { vite: '^5' } }),
    'src/a.tsx': "import {supabase} from './supabase'; supabase.from('orders').select();",
  }));
  assert.equal(r.diagnostic.capabilities.find((c) => c.id === 'data')!.state, 'unknown');
  assert.equal(r.supabase.confidence, 'medium');
});

test('projeto sem Supabase não gera falsos positivos', async () => {
  const r = await scanProject(mem({ 'package.json': JSON.stringify({ dependencies: { react: '^18', express: '^4' }, devDependencies: { vite: '^5' } }), 'src/a.tsx': 'Array.from("abc"); fetch("/x");' }));
  assert.equal(r.supabase.detected, false);
  assert.equal(r.supabase.confidence, 'none');
  assert.ok(r.diagnostic.capabilities.filter((c) => ['auth', 'data', 'storage', 'realtime', 'functions'].includes(c.id)).every((c) => c.state === 'not_used'));
  assert.ok(r.stack.roles.backend);
});

test('storage.from não é confundido com tabela', async () => {
  const r = await scanProject(mem({ 'a.ts': "import {supabase} from 'x';\nsupabase.storage\n  .from('docs').upload('a', b);\nsupabase.from('notes').select();" }));
  assert.deepEqual(Object.keys(r.supabase.data.tables), ['notes']);
  assert.deepEqual(r.supabase.storage.buckets, ['docs']);
});

test('auditoria estática de dependências: scripts de ciclo de vida, git/URL, sem lockfile', async () => {
  const r = await scanProject(mem({ 'package.json': JSON.stringify({ scripts: { postinstall: 'node x.js', prepare: 'husky' }, dependencies: { a: 'github:evil/pkg', b: 'https://evil.example/x.tgz', c: '^1.0.0', d: 'file:../d' } }) }));
  const codes = r.findings.map((f) => f.code);
  assert.equal(codes.filter((c) => c === 'deps.non_registry').length, 2);
  assert.equal(codes.filter((c) => c === 'deps.lifecycle_script').length, 2);
  assert.ok(codes.includes('deps.no_lockfile') && codes.includes('deps.local_path') && codes.includes('deps.audit_not_run'));
  assert.equal(r.diagnostic.capabilities.find((c) => c.id === 'dependencies')!.state, 'adaptation');
});

test('segredos em código-fonte: detectados com arquivo/linha, sem valores', async () => {
  const r = await scanFixture({ 'src/legacy/admin.ts': LEAKY_SOURCE });
  const sec = r.findings.filter((f) => f.category === 'secret' && f.file === 'src/legacy/admin.ts');
  const codes = sec.map((f) => f.code);
  for (const c of ['secret.supabase_service_role', 'secret.supabase_anon_key', 'secret.db_url_with_password', 'secret.github_token', 'secret.generic_secret']) assert.ok(codes.includes(c), c);
  assert.equal(sec.find((f) => f.code === 'secret.supabase_service_role')!.severity, 'critical');
  assert.equal(sec.find((f) => f.code === 'secret.supabase_service_role')!.line, 2);
  assert.equal(sec.find((f) => f.code === 'secret.supabase_anon_key')!.severity, 'info');
  assert.equal(r.diagnostic.capabilities.find((c) => c.id === 'secrets')!.state, 'blocking');
});

test('CANÁRIOS: nenhum valor sensível aparece em ScanResult, relatório ou plano', async () => {
  const r = await scanFixture({ 'src/legacy/admin.ts': LEAKY_SOURCE });
  const dump = JSON.stringify(r) + renderReport(r, 'Fixture');
  for (const c of [...CANARIES, FAKE_SERVICE_JWT, 'ghp_', 'eyJ', 'CANARY_']) assert.ok(!dump.includes(c), `vazou: ${c.slice(0, 12)}…`);
});

test('redactSecrets remove segredos reconhecíveis de qualquer texto', () => {
  const out = redactSecrets(`erro ao ler ${FAKE_SERVICE_JWT} e postgres://u:CANARY_DB_PASSWORD_0003@h/db e -----BEGIN PRIVATE KEY-----`);
  assert.ok(!out.includes('CANARY') && !out.includes('eyJ'));
  assert.ok(out.includes('[REDACTED:jwt]') && out.includes('[REDACTED:db_url_with_password]') && out.includes('[REDACTED:private_key]'));
});

test('arquivos binários/enormes são inventariados mas não lidos como texto', async () => {
  let reads = 0;
  const big: ScanFile = { path: 'src/big.ts', size: 5 * 1024 * 1024, read: async () => { reads++; return Buffer.alloc(5 * 1024 * 1024); } };
  const bin: ScanFile = { path: 'src/bin.ts', size: 10, read: async () => Buffer.from([0, 1, 2, 3]) };
  const img: ScanFile = { path: 'public/a.png', size: 10, read: async () => { reads++; return Buffer.alloc(10); } };
  const r = await scanProject([big, bin, img]);
  assert.equal(reads, 0);
  assert.equal(r.inventory.length, 3);
});

test('relatório Markdown contém seções obrigatórias', async () => {
  const md = renderReport(await scanFixture(), 'Tarefas');
  for (const h of ['# Relatório de engenharia — Tarefas', '## Resumo', '## Arquitetura', '## Inventário de tecnologias', '## Stack declarada', '## Diagnóstico por capacidade', '## Supabase', '## Variáveis de ambiente (somente nomes)', '## Achados', '## Plano de migração', '## Limitações']) assert.ok(md.includes(h), h);
});

test('determinismo: duas análises do mesmo conteúdo são idênticas', async () => {
  assert.deepEqual(await scanFixture(), await scanFixture());
});
