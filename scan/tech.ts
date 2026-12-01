import type { DepsReport, Effort, ScanFile, SupabaseReport, TechItem } from './types.ts';
import { declaredIndex } from './deps.ts';
import { isTestPath } from './classify.ts';

/**
 * Inventário de tecnologias: ponto de partida para operadores e futuros agentes.
 * `portability` é relativa à infraestrutura própria (VPS): portable = roda igual; adapt = exige configuração/serviço;
 * replace = depende de plataforma proprietária e precisa ser substituída; remove = só serve à plataforma de origem.
 */
interface Def { id: string; name: string; category: TechItem['category']; pkgs: (string | RegExp)[]; portability: TechItem['portability']; effort: Effort; risk?: string; note?: string }

const DEFS: Def[] = [
  { id: 'react', name: 'React', category: 'framework', pkgs: ['react'], portability: 'portable', effort: 'none' },
  { id: 'vue', name: 'Vue', category: 'framework', pkgs: ['vue'], portability: 'portable', effort: 'none' },
  { id: 'svelte', name: 'Svelte', category: 'framework', pkgs: ['svelte'], portability: 'portable', effort: 'none' },
  { id: 'angular', name: 'Angular', category: 'framework', pkgs: ['@angular/core'], portability: 'portable', effort: 'none' },
  { id: 'next', name: 'Next.js', category: 'framework', pkgs: ['next'], portability: 'adapt', effort: 'M', note: 'Requer runtime Node (SSR/rotas) salvo export estático.' },
  { id: 'nuxt', name: 'Nuxt', category: 'framework', pkgs: ['nuxt'], portability: 'adapt', effort: 'M', note: 'Servidor Nitro no destino.' },
  { id: 'tanstack-start', name: 'TanStack Start', category: 'framework', pkgs: ['@tanstack/react-start', '@tanstack/start'], portability: 'adapt', effort: 'M', note: 'SSR/server functions: precisa de processo Node no destino.' },
  { id: 'vite', name: 'Vite', category: 'build', pkgs: ['vite'], portability: 'portable', effort: 'none' },
  { id: 'typescript', name: 'TypeScript', category: 'language', pkgs: ['typescript'], portability: 'portable', effort: 'none' },
  { id: 'tailwind', name: 'Tailwind CSS', category: 'styling', pkgs: ['tailwindcss', '@tailwindcss/vite'], portability: 'portable', effort: 'none' },
  { id: 'shadcn', name: 'shadcn/ui + Radix UI', category: 'ui', pkgs: [/^@radix-ui\//], portability: 'portable', effort: 'none' },
  { id: 'lucide', name: 'Lucide (ícones)', category: 'ui', pkgs: ['lucide-react'], portability: 'portable', effort: 'none' },
  { id: 'tanstack-query', name: 'TanStack Query', category: 'state', pkgs: ['@tanstack/react-query'], portability: 'portable', effort: 'none' },
  { id: 'tanstack-router', name: 'TanStack Router', category: 'routing', pkgs: ['@tanstack/react-router'], portability: 'portable', effort: 'none' },
  { id: 'react-router', name: 'React Router', category: 'routing', pkgs: ['react-router-dom', 'react-router'], portability: 'portable', effort: 'none', note: 'SPA precisa de fallback para index.html no proxy.' },
  { id: 'zustand', name: 'Zustand', category: 'state', pkgs: ['zustand'], portability: 'portable', effort: 'none' },
  { id: 'rhf', name: 'React Hook Form', category: 'forms', pkgs: ['react-hook-form', '@hookform/resolvers'], portability: 'portable', effort: 'none' },
  { id: 'zod', name: 'Zod', category: 'validation', pkgs: ['zod'], portability: 'portable', effort: 'none' },
  { id: 'recharts', name: 'Recharts', category: 'charts', pkgs: ['recharts'], portability: 'portable', effort: 'none' },
  { id: 'date-fns', name: 'date-fns', category: 'utility', pkgs: ['date-fns'], portability: 'portable', effort: 'none' },
  { id: 'supabase-js', name: 'Supabase (cliente)', category: 'backend', pkgs: [/^@supabase\//], portability: 'replace', effort: 'L', risk: 'Acoplamento à API do Supabase (auth, dados, storage, realtime).', note: 'Modalidade A+ (PostgREST+GoTrue) reduz o esforço.' },
  { id: 'drizzle', name: 'Drizzle ORM', category: 'orm', pkgs: ['drizzle-orm', 'drizzle-kit'], portability: 'portable', effort: 'S', note: 'Compatível com PostgreSQL nativo.' },
  { id: 'prisma', name: 'Prisma', category: 'orm', pkgs: ['prisma', '@prisma/client'], portability: 'portable', effort: 'S', risk: 'Engine binária no build: instalar somente em sandbox.' },
  { id: 'pg', name: 'Driver PostgreSQL', category: 'database', pkgs: ['pg', 'postgres', '@neondatabase/serverless'], portability: 'portable', effort: 'none' },
  { id: 'express', name: 'Express', category: 'backend', pkgs: ['express'], portability: 'portable', effort: 'none' },
  { id: 'fastify', name: 'Fastify', category: 'backend', pkgs: ['fastify'], portability: 'portable', effort: 'none' },
  { id: 'hono', name: 'Hono', category: 'backend', pkgs: ['hono'], portability: 'portable', effort: 'none' },
  { id: 'stripe', name: 'Stripe', category: 'payments', pkgs: ['stripe', '@stripe/stripe-js', '@stripe/react-stripe-js'], portability: 'portable', effort: 'S', risk: 'Integração financeira: credenciais próprias e webhooks públicos.' },
  { id: 'mercadopago', name: 'Mercado Pago', category: 'payments', pkgs: ['mercadopago', /^@mercadopago\//], portability: 'portable', effort: 'S', risk: 'Integração financeira: credenciais próprias e webhooks públicos.' },
  { id: 'openai', name: 'OpenAI SDK', category: 'ai', pkgs: ['openai'], portability: 'portable', effort: 'S', risk: 'Custos variáveis; chave somente no servidor.' },
  { id: 'anthropic', name: 'Anthropic SDK', category: 'ai', pkgs: ['@anthropic-ai/sdk'], portability: 'portable', effort: 'S', risk: 'Custos variáveis; chave somente no servidor.' },
  { id: 'resend', name: 'Resend', category: 'messaging', pkgs: ['resend'], portability: 'portable', effort: 'S' },
  { id: 'sentry', name: 'Sentry', category: 'monitoring', pkgs: [/^@sentry\//], portability: 'portable', effort: 'S' },
  { id: 'vitest', name: 'Vitest', category: 'testing', pkgs: ['vitest'], portability: 'portable', effort: 'none' },
  { id: 'playwright', name: 'Playwright', category: 'testing', pkgs: ['@playwright/test', 'playwright'], portability: 'portable', effort: 'none' },
  { id: 'eslint', name: 'ESLint', category: 'build', pkgs: ['eslint'], portability: 'portable', effort: 'none' },
  { id: 'lovable-tagger', name: 'Lovable Tagger', category: 'platform', pkgs: ['lovable-tagger'], portability: 'remove', effort: 'S', note: 'Plugin de desenvolvimento da Lovable; dispensável fora da plataforma.' },
  { id: 'cf-workers', name: 'Cloudflare Workers', category: 'runtime', pkgs: ['wrangler', '@cloudflare/workers-types'], portability: 'adapt', effort: 'M' },
];

/** Mapa pacote -> arquivos que o importam (somente leitura de texto; nada é resolvido ou executado). */
function importIndex(texts: Map<string, string>): Map<string, Set<string>> {
  const idx = new Map<string, Set<string>>();
  for (const [file, text] of texts) {
    if (!/\.(tsx?|jsx?|mjs|cjs|vue|svelte)$/.test(file) || isTestPath(file)) continue;
    for (const m of text.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]((?:npm:)?(@[\w.-]+\/[\w.-]+|[\w.-]+))[^'"]*['"]/g)) {
      const name = m[2];
      (idx.get(name) ?? idx.set(name, new Set()).get(name)!).add(file);
    }
  }
  return idx;
}

export function inventoryTech(files: ScanFile[], deps: DepsReport, texts: Map<string, string>, sb: SupabaseReport): TechItem[] {
  const idx = importIndex(texts);
  const out: TechItem[] = [];
  const declared = declaredIndex(deps.packages);
  for (const def of DEFS) {
    const matched = [...declared.values()].filter((p) => def.pkgs.some((x) => (typeof x === 'string' ? p.name === x : x.test(p.name))));
    if (!matched.length) continue;
    const names = matched.map((p) => p.name).sort();
    const importers = new Set<string>();
    for (const n of names) for (const f of idx.get(n) ?? []) importers.add(f);
    // Versão da tecnologia = versão do pacote PRINCIPAL (primeiro nome exato da definição). Pacotes auxiliares
    // (ex.: @hookform/resolvers, @stripe/stripe-js) têm versões próprias e aparecem em `versions`, nunca agregadas.
    const primaryName = def.pkgs.find((x): x is string => typeof x === 'string' && declared.has(x));
    const versions = matched.map((p) => ({ package: p.name, version: p.version })).sort((a, b) => a.package.localeCompare(b.package));
    out.push({
      id: def.id, name: def.name, category: def.category, ...(primaryName ? { version: declared.get(primaryName)!.version } : {}), versions,
      packages: names, components: names.length, usedInFiles: importers.size,
      evidence: [...new Set(matched.map((p) => `${p.name} ${p.version} — ${p.file} (${p.section})`))].slice(0, 6),
      portability: def.portability, effort: def.effort, ...(def.risk ? { risk: def.risk } : {}), ...(def.note ? { note: def.note } : {}),
      basis: 'observed',
    });
  }

  // Tecnologias sem pacote npm declarado (evidência por arquivos).
  const paths = files.map((f) => f.path);
  const sqlFiles = paths.filter((p) => p.toLowerCase().endsWith('.sql')).length;
  if (sqlFiles > 0) {
    out.push({ id: 'postgresql', name: 'PostgreSQL (SQL/migrations)', category: 'database', packages: [], components: sb.sql.tables.length, usedInFiles: sqlFiles,
      evidence: [`${sqlFiles} arquivo(s) SQL`, `${sb.sql.tables.length} tabela(s), ${sb.sql.policies.length} policy(ies) RLS, ${sb.sql.functions.length} função(ões)`],
      portability: 'portable', effort: sb.sql.policies.length ? 'M' : 'S', note: 'As migrations podem divergir do banco real.', basis: 'observed' });
  }
  if (sb.functions.names.length) {
    out.push({ id: 'deno', name: 'Deno (Edge Functions)', category: 'runtime', packages: [], components: sb.functions.names.length, usedInFiles: paths.filter((p) => p.startsWith('supabase/functions/')).length,
      evidence: sb.functions.names.slice(0, 6).map((n) => `supabase/functions/${n}`), portability: 'adapt', effort: sb.functions.names.length > 6 ? 'L' : 'M',
      risk: sb.functions.lovableAiGateway ? 'Usa o gateway de IA da Lovable (sem equivalente próprio).' : undefined, basis: 'observed' });
  }
  if (sb.detected && !out.some((t) => t.id === 'supabase-js')) {
    out.push({ id: 'supabase-js', name: 'Supabase', category: 'backend', packages: [], components: 0, usedInFiles: 0, evidence: sb.evidence.slice(0, 4), portability: 'replace', effort: 'L', basis: 'inferred' });
  }
  const docker = paths.filter((p) => /(^|\/)(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/.test(p));
  if (docker.length) out.push({ id: 'docker', name: 'Docker', category: 'infra', packages: [], components: docker.length, usedInFiles: docker.length, evidence: docker.slice(0, 4), portability: 'portable', effort: 'S', note: 'Definições do projeto importado não são executadas pelo XImport.', basis: 'observed' });
  for (const t of out) if (t.risk === undefined) delete t.risk;
  return out;
}
