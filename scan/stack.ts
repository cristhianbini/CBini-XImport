import type { DepsReport, ScanFile, StackReport } from './types.ts';
import { classify } from './classify.ts';
import { declaredIndex } from './deps.ts';

const FRAMEWORKS: [string, string][] = [
  ['react', 'React'], ['vite', 'Vite'], ['typescript', 'TypeScript'], ['tailwindcss', 'Tailwind CSS'], ['react-router-dom', 'React Router'],
  ['@tanstack/react-query', 'TanStack Query'], ['react-hook-form', 'React Hook Form'], ['zod', 'Zod'], ['next', 'Next.js'], ['vue', 'Vue'],
  ['svelte', 'Svelte'], ['@angular/core', 'Angular'], ['express', 'Express'], ['fastify', 'Fastify'], ['hono', 'Hono'], ['@nestjs/core', 'NestJS'],
  ['@radix-ui/react-slot', 'Radix UI (shadcn/ui)'], ['recharts', 'Recharts'], ['@supabase/supabase-js', 'Supabase JS'],
];
const DB_PKGS: [string, string][] = [
  ['@supabase/supabase-js', 'supabase'], ['pg', 'postgresql'], ['postgres', 'postgresql'], ['prisma', 'prisma'], ['@prisma/client', 'prisma'], ['drizzle-orm', 'drizzle'],
  ['mongoose', 'mongodb'], ['mysql2', 'mysql'], ['better-sqlite3', 'sqlite'], ['firebase', 'firebase'], ['typeorm', 'typeorm'], ['knex', 'knex'],
];

export function detectStack(files: ScanFile[], deps: DepsReport, texts: Map<string, string>): StackReport {
  const languages: Record<string, number> = {};
  for (const f of files) { const l = classify(f.path).language; if (l && l !== 'json' && l !== 'markdown') languages[l] = (languages[l] ?? 0) + 1; }

  const byName = declaredIndex(deps.packages);
  const frameworks: StackReport['frameworks'] = [];
  for (const [pkg, label] of FRAMEWORKS) {
    const p = byName.get(pkg);
    if (p) frameworks.push({ name: label, version: p.version, evidence: `${p.file} (${p.section})` });
  }
  if (files.some((f) => f.path === 'components.json')) frameworks.push({ name: 'shadcn/ui', evidence: 'components.json' });
  const hasDenoFns = files.some((f) => /^supabase\/functions\//.test(f.path));
  if (hasDenoFns) frameworks.push({ name: 'Deno (Supabase Edge Functions)', evidence: 'supabase/functions/' });

  const buildTool = byName.has('vite') ? 'vite' : byName.has('next') ? 'next' : byName.has('webpack') ? 'webpack' : null;
  const database = [...new Set(DB_PKGS.filter(([n]) => byName.has(n)).map(([, l]) => l))];
  if (files.some((f) => /^supabase\/migrations\//.test(f.path) || f.path.endsWith('.sql')) && !database.includes('postgresql')) database.push('postgresql');

  const frontend = ['react', 'vue', 'svelte', 'next', '@angular/core'].some((n) => byName.has(n)) || files.some((f) => f.path === 'index.html');
  const serverPkgs = ['express', 'fastify', 'hono', '@nestjs/core', 'koa'].filter((n) => byName.has(n));
  const backend = serverPkgs.length > 0 || hasDenoFns || files.some((f) => /^(server|backend|api)\//.test(f.path) || f.path === 'requirements.txt');
  const apis = [...serverPkgs];
  if (hasDenoFns) apis.push('supabase-edge-functions');
  if (byName.has('@supabase/supabase-js')) apis.push('supabase-postgrest');

  const evidence: string[] = [];
  if (byName.has('lovable-tagger')) evidence.push('dependência lovable-tagger');
  if (files.some((f) => f.path.startsWith('.lovable/'))) evidence.push('diretório .lovable/');
  if (files.some((f) => f.path.startsWith('public/lovable-uploads/'))) evidence.push('public/lovable-uploads/');
  const html = texts.get('index.html') ?? '';
  if (/gptengineer\.js|gpteng\.co|lovable\.(dev|app)/i.test(html)) evidence.push('referências Lovable em index.html');
  if (/\bsrc\/integrations\/supabase\/client\.ts\b/.test([...files.map((f) => f.path)].join('\n'))) evidence.push('src/integrations/supabase/client.ts (padrão Lovable)');

  return { languages, frameworks, buildTool, roles: { frontend, backend, database, apis }, lovable: { detected: evidence.length >= 2 || byName.has('lovable-tagger'), evidence } };
}
