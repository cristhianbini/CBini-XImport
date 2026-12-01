import type { ArchitectureReport, Confidence, DepsReport, Detection, Evidence, ScanFile } from './types.ts';
import { lineOf, isTestPath } from './classify.ts';

/**
 * Classificação arquitetural por evidências estáticas.
 * Regra de ouro: nunca presumir que React+Vite é SPA. Cada detecção carrega evidência, confiança e
 * a base da afirmação (observado no arquivo × inferido por convenção × depende de validação).
 */

interface Ctx { paths: string[]; pathSet: Set<string>; deps: Map<string, { version: string; file: string }>; texts: Map<string, string> }

const has = (c: Ctx, ...names: string[]) => names.some((n) => c.deps.has(n));
const depEv = (c: Ctx, name: string): Evidence => ({ file: c.deps.get(name)?.file, detail: `dependência ${name}${c.deps.get(name)?.version ? ` ${c.deps.get(name)!.version}` : ''}` });
const findPath = (c: Ctx, re: RegExp) => c.paths.filter((p) => re.test(p));

function grep(c: Ctx, fileRe: RegExp, re: RegExp, max = 5): Evidence[] {
  const out: Evidence[] = [];
  for (const [file, text] of c.texts) {
    if (!fileRe.test(file) || isTestPath(file)) continue;
    const m = re.exec(text);
    if (m) out.push({ file, line: lineOf(text, m.index), detail: m[0].slice(0, 80) });
    if (out.length >= max) break;
  }
  return out;
}

/** Invariante: sem evidência não há confiança alta nem "fato observado" (regressão: Nitro "alta" sem evidências). */
function det(id: string, label: string, kind: Detection['kind'], confidence: Confidence, basis: Detection['basis'], evidence: Evidence[], note?: string): Detection {
  const ev = evidence.filter((e) => e.detail || e.file).slice(0, 8);
  if (!ev.length) { confidence = 'low'; basis = 'needs_validation'; }
  return { id, label, kind, confidence, basis, evidence: ev, ...(note ? { note } : {}) };
}

const PAYMENTS: [string[], string, RegExp][] = [
  [['stripe', '@stripe/stripe-js', '@stripe/react-stripe-js'], 'Stripe', /api\.stripe\.com/],
  [['mercadopago', '@mercadopago/sdk-react', '@mercadopago/sdk-js'], 'Mercado Pago', /api\.mercadopago\.com/],
  [['pagarme'], 'Pagar.me', /api\.pagar\.me/],
  [['asaas'], 'Asaas', /api\.asaas\.com|sandbox\.asaas\.com/],
  [['@paypal/react-paypal-js', '@paypal/checkout-server-sdk', '@paypal/paypal-js'], 'PayPal', /api(-m)?\.(sandbox\.)?paypal\.com/],
  [['pagseguro', 'pagseguro-nodejs'], 'PagSeguro', /pagseguro\.uol\.com\.br|api\.pagseguro\.com/],
  [['iugu'], 'Iugu', /api\.iugu\.com/],
  [['sdk-node-apis-efi', 'gn-api-sdk-node'], 'Efí (Gerencianet)', /api\.gerencianet\.com\.br|efipay\.com\.br/],
  [['braintree'], 'Braintree', /braintreegateway\.com/],
];

const EXTERNAL: [string[], string, RegExp | null][] = [
  [['openai'], 'OpenAI', /api\.openai\.com/],
  [['@anthropic-ai/sdk'], 'Anthropic', /api\.anthropic\.com/],
  [['@google/generative-ai', '@google/genai'], 'Google Gemini', /generativelanguage\.googleapis\.com/],
  [[], 'Gateway de IA da Lovable', /ai\.gateway\.lovable\.dev/],
  [['resend'], 'Resend (e-mail)', /api\.resend\.com/],
  [['@sendgrid/mail'], 'SendGrid (e-mail)', /api\.sendgrid\.com/],
  [['nodemailer'], 'SMTP (nodemailer)', null],
  [['twilio'], 'Twilio (SMS/voz)', /api\.twilio\.com/],
  [[], 'WhatsApp Cloud API', /graph\.facebook\.com\/v\d+/],
  [['@aws-sdk/client-s3', 'aws-sdk'], 'AWS', /amazonaws\.com/],
  [['firebase', 'firebase-admin'], 'Firebase', /firebaseio\.com|googleapis\.com\/identitytoolkit/],
  [['@sentry/react', '@sentry/node', '@sentry/browser'], 'Sentry', /ingest\.sentry\.io/],
  [['posthog-js'], 'PostHog', /posthog\.com/],
  [['@react-google-maps/api', '@googlemaps/js-api-loader'], 'Google Maps', /maps\.googleapis\.com/],
];

const QUEUES = ['bullmq', 'bull', 'bee-queue', 'pg-boss', 'agenda', 'node-cron', 'cron', '@trigger.dev/sdk', 'inngest', 'graphile-worker'];
const API_SERVERS = ['express', 'fastify', 'hono', 'koa', '@nestjs/core', 'elysia', '@hapi/hapi'];
const CODE = /\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro)$/;

export function analyzeArchitecture(files: ScanFile[], deps: DepsReport, texts: Map<string, string>): ArchitectureReport {
  const paths = files.map((f) => f.path);
  const depMap = new Map<string, { version: string; file: string }>();
  for (const p of deps.packages) if (!depMap.has(p.name)) depMap.set(p.name, { version: p.version, file: p.file });
  const c: Ctx = { paths, pathSet: new Set(paths), deps: depMap, texts };
  const d: Detection[] = [];

  // ---- Frameworks de renderização ----
  type R = { r: ArchitectureReport['rendering']; conf: Confidence; basis: Detection['basis']; why: string };
  const candidates: R[] = [];

  const nextCfg = findPath(c, /(^|\/)next\.config\.(js|mjs|cjs|ts)$/);
  if (has(c, 'next')) {
    const exportMode = nextCfg.some((p) => /output\s*:\s*['"]export['"]/.test(texts.get(p) ?? ''));
    const apiRoutes = findPath(c, /(^|\/)(pages\/api\/|app\/.*\/route\.(t|j)sx?$)/);
    d.push(det('next', 'Next.js', 'framework', 'high', 'observed', [depEv(c, 'next'), ...nextCfg.map((f) => ({ file: f, detail: 'configuração Next.js' })), ...apiRoutes.slice(0, 3).map((f) => ({ file: f, detail: 'rota de servidor' }))]));
    candidates.push(exportMode
      ? { r: 'ssg', conf: 'high', basis: 'observed', why: 'Next.js com output: "export" (geração estática).' }
      : { r: 'hybrid', conf: 'medium', basis: 'inferred', why: 'Next.js sem export estático: renderização no servidor e/ou rotas de API exigem runtime Node.' });
  }
  if (has(c, 'nuxt', 'nuxt3')) {
    const cfg = findPath(c, /(^|\/)nuxt\.config\.(ts|js|mjs)$/);
    const spa = cfg.some((p) => /ssr\s*:\s*false/.test(texts.get(p) ?? ''));
    d.push(det('nuxt', 'Nuxt', 'framework', 'high', 'observed', [depEv(c, has(c, 'nuxt') ? 'nuxt' : 'nuxt3'), ...cfg.map((f) => ({ file: f, detail: 'configuração Nuxt' }))]));
    candidates.push(spa ? { r: 'spa', conf: 'high', basis: 'observed', why: 'Nuxt com ssr: false.' } : { r: 'hybrid', conf: 'medium', basis: 'inferred', why: 'Nuxt com SSR (padrão) exige servidor Nitro.' });
  }
  const startPkgs = ['@tanstack/react-start', '@tanstack/start', '@tanstack/solid-start'].filter((n) => c.deps.has(n));
  if (startPkgs.length) {
    d.push(det('tanstack-start', 'TanStack Start', 'framework', 'high', 'observed', [...startPkgs.map((n) => depEv(c, n)), ...grep(c, /(^|\/)(app\.config|vite\.config)\.(t|j)s$/, /tanstack(Start|\/react-start)/)]));
    candidates.push({ r: 'hybrid', conf: 'medium', basis: 'inferred', why: 'TanStack Start renderiza no servidor (SSR/streaming) e expõe server functions: requer runtime de servidor.' });
  }
  const nitroPkgs = ['nitropack', 'nitro', 'vinxi'].filter((n) => c.deps.has(n));
  const nitroCfg = findPath(c, /(^|\/)nitro\.config\.(t|j)s$/);
  const nitroCode = grep(c, /(^|\/)(app|vite)\.config\.(t|j)s$/, /\bnitro\s*:|\bserver\s*:\s*\{\s*preset/, 2);
  if (nitroPkgs.length || nitroCfg.length || nitroCode.length) {
    d.push(det('nitro', 'Nitro (servidor)', 'runtime', nitroPkgs.length || nitroCfg.length ? 'high' : 'medium', nitroPkgs.length || nitroCfg.length ? 'observed' : 'inferred',
      [...nitroPkgs.map((n) => depEv(c, n)), ...nitroCfg.map((f) => ({ file: f, detail: 'configuração Nitro' })), ...nitroCode], 'O preset do Nitro define como o servidor roda no destino (node-server recomendado para VPS).'));
  }
  const remix = ['@remix-run/react', '@remix-run/node', '@react-router/dev'].filter((n) => c.deps.has(n));
  if (remix.length) { d.push(det('remix', 'Remix / React Router (modo framework)', 'framework', 'high', 'observed', remix.map((n) => depEv(c, n)))); candidates.push({ r: 'hybrid', conf: 'medium', basis: 'inferred', why: 'Remix/React Router framework renderiza no servidor por padrão.' }); }
  if (has(c, 'astro')) {
    const srv = findPath(c, /(^|\/)astro\.config\.(m?js|ts)$/).some((p) => /output\s*:\s*['"](server|hybrid)['"]/.test(texts.get(p) ?? ''));
    d.push(det('astro', 'Astro', 'framework', 'high', 'observed', [depEv(c, 'astro')]));
    candidates.push(srv ? { r: 'hybrid', conf: 'high', basis: 'observed', why: 'Astro com output server/hybrid.' } : { r: 'ssg', conf: 'medium', basis: 'inferred', why: 'Astro gera páginas estáticas por padrão.' });
  }
  if (has(c, '@sveltejs/kit')) { d.push(det('sveltekit', 'SvelteKit', 'framework', 'high', 'observed', [depEv(c, '@sveltejs/kit')])); candidates.push({ r: 'hybrid', conf: 'medium', basis: 'inferred', why: 'SvelteKit renderiza no servidor por padrão (depende do adapter).' }); }
  if (has(c, 'vike', 'vite-plugin-ssr')) { d.push(det('vike', 'Vike (SSR sobre Vite)', 'framework', 'high', 'observed', [depEv(c, has(c, 'vike') ? 'vike' : 'vite-plugin-ssr')])); candidates.push({ r: 'ssr', conf: 'high', basis: 'observed', why: 'Vike/vite-plugin-ssr indica SSR.' }); }

  if (candidates.length === 0 && has(c, 'vite')) {
    const ui = ['react', 'vue', 'svelte', 'solid-js', 'preact'].find((n) => c.deps.has(n));
    const html = c.pathSet.has('index.html') ? texts.get('index.html') ?? '' : '';
    const mount = /id=["'](root|app)["']/.test(html);
    const entry = grep(c, /^src\/main\.(t|j)sx?$/, /createRoot|createApp|ReactDOM\.render|mount\(/, 1);
    if (ui && html) {
      const conf: Confidence = mount && entry.length ? 'high' : 'medium';
      candidates.push({ r: 'spa', conf, basis: mount && entry.length ? 'observed' : 'inferred', why: `Vite + ${ui} com index.html${mount ? ' e ponto de montagem no cliente' : ''}, sem framework de SSR detectado.` });
      d.push(det('vite-spa', 'SPA com Vite', 'rendering', conf, mount && entry.length ? 'observed' : 'inferred', [depEv(c, 'vite'), { file: 'index.html', detail: mount ? 'ponto de montagem #root/#app' : 'index.html' }, ...entry]));
    }
  }
  if (candidates.length === 0 && c.pathSet.has('index.html') && !deps.packages.length) {
    candidates.push({ r: 'static', conf: 'medium', basis: 'inferred', why: 'HTML estático sem manifesto de pacotes.' });
  }

  // ---- Backends, runtimes e serviços ----
  const srv = API_SERVERS.filter((n) => c.deps.has(n));
  if (srv.length) d.push(det('api-server', `Servidor de API (${srv.join(', ')})`, 'service', 'high', 'observed', [...srv.map((n) => depEv(c, n)), ...grep(c, CODE, /\.listen\(\s*[\w.]+/, 3)]));
  const edge = [...new Set(findPath(c, /^supabase\/functions\/[^/_][^/]*\//).map((p) => p.split('/')[2]))];
  if (edge.length) d.push(det('supabase-edge', `Supabase Edge Functions (${edge.length})`, 'runtime', 'high', 'observed', edge.slice(0, 8).map((n) => ({ file: `supabase/functions/${n}/`, detail: `função ${n}` })), 'Executam em Deno; precisam de runtime próprio na infraestrutura de destino.'));
  const wrangler = findPath(c, /(^|\/)wrangler\.(toml|json|jsonc)$/);
  if (wrangler.length || has(c, '@cloudflare/workers-types', 'wrangler')) d.push(det('cf-workers', 'Cloudflare Workers', 'runtime', wrangler.length ? 'high' : 'medium', wrangler.length ? 'observed' : 'inferred', [...wrangler.map((f) => ({ file: f, detail: 'configuração wrangler' })), ...['@cloudflare/workers-types', 'wrangler'].filter((n) => c.deps.has(n)).map((n) => depEv(c, n))]));
  const netlify = findPath(c, /^netlify\/functions\//); const vercel = c.pathSet.has('vercel.json');
  if (netlify.length) d.push(det('netlify-fn', 'Netlify Functions', 'runtime', 'high', 'observed', [{ file: 'netlify/functions/', detail: `${netlify.length} arquivo(s)` }]));
  if (vercel) d.push(det('vercel', 'Configuração Vercel', 'runtime', 'medium', 'observed', [{ file: 'vercel.json', detail: 'configuração de deploy' }], 'Pode conter rewrites/funções específicas da plataforma.'));
  if (has(c, 'deno') || c.pathSet.has('deno.json') || c.pathSet.has('deno.jsonc') || edge.length) {
    d.push(det('deno', 'Deno', 'runtime', 'high', 'observed', [...(edge.length ? [{ file: 'supabase/functions/', detail: 'Edge Functions em Deno' }] : []), ...['deno.json', 'deno.jsonc'].filter((f) => c.pathSet.has(f)).map((f) => ({ file: f, detail: 'configuração Deno' }))]));
  }

  // ---- Estrutura ----
  const manifests = findPath(c, /(^|\/)package\.json$/);
  const rootPkg = texts.get('package.json') ?? '';
  const wsTools: string[] = [];
  if (/"workspaces"\s*:/.test(rootPkg)) wsTools.push('npm/yarn workspaces');
  if (c.pathSet.has('pnpm-workspace.yaml')) wsTools.push('pnpm workspaces');
  for (const [f, t] of [['turbo.json', 'Turborepo'], ['nx.json', 'Nx'], ['lerna.json', 'Lerna']] as const) if (c.pathSet.has(f)) wsTools.push(t);
  const monorepo = { detected: wsTools.length > 0 || manifests.length > 2, tools: wsTools, packages: manifests.filter((m) => m !== 'package.json').map((m) => m.replace(/\/package\.json$/, '')).slice(0, 20) };
  if (monorepo.detected) d.push(det('monorepo', 'Monorepositório', 'structure', wsTools.length ? 'high' : 'medium', wsTools.length ? 'observed' : 'inferred', [...wsTools.map((t) => ({ detail: t })), { detail: `${manifests.length} package.json` }]));
  const docker = findPath(c, /(^|\/)(Dockerfile(\.[\w-]+)?|docker-compose\.ya?ml|compose\.ya?ml)$/);
  if (docker.length) d.push(det('containers', 'Containers (Docker)', 'service', 'high', 'observed', docker.map((f) => ({ file: f, detail: 'definição de container' })), 'Arquivos Docker do projeto importado NUNCA são executados pelo XImport.'));

  // ---- Jobs, filas e webhooks ----
  const q = QUEUES.filter((n) => c.deps.has(n));
  const cron = grep(c, /\.sql$/i, /cron\.schedule\s*\(/i, 3);
  if (q.length || cron.length) d.push(det('jobs', 'Jobs, agendamentos e filas', 'service', 'high', 'observed', [...q.map((n) => depEv(c, n)), ...cron]));
  const hooksByPath = findPath(c, /webhook/i).filter((p) => CODE.test(p) && !isTestPath(p));
  const hooksByCode = grep(c, CODE, /constructEvent\(|x-hub-signature|x-signature|stripe-signature|webhook_secret|WEBHOOK_SECRET/i, 4);
  if (hooksByPath.length || hooksByCode.length) d.push(det('webhooks', 'Webhooks (entrada de eventos externos)', 'integration', hooksByCode.length ? 'high' : 'medium', hooksByCode.length ? 'observed' : 'inferred', [...hooksByPath.slice(0, 4).map((f) => ({ file: f, detail: 'arquivo com "webhook" no caminho' })), ...hooksByCode], 'Precisam de URL pública estável e validação de assinatura no destino.'));

  // ---- Integrações financeiras e externas ----
  for (const [pkgs, label, re] of PAYMENTS) {
    const ev = [...pkgs.filter((n) => c.deps.has(n)).map((n) => depEv(c, n)), ...grep(c, CODE, re, 3)];
    if (ev.length) d.push(det(`pay-${label.toLowerCase().replace(/\W+/g, '-')}`, `Pagamentos: ${label}`, 'integration', pkgs.some((n) => c.deps.has(n)) ? 'high' : 'medium', 'observed', ev, 'Integração financeira: exige credenciais próprias, ambiente de homologação do provedor e validação humana antes de qualquer teste.'));
  }
  for (const [pkgs, label, re] of EXTERNAL) {
    const ev = [...pkgs.filter((n) => c.deps.has(n)).map((n) => depEv(c, n)), ...(re ? grep(c, CODE, re, 3) : [])];
    if (ev.length) d.push(det(`ext-${label.toLowerCase().replace(/\W+/g, '-')}`, label, 'integration', 'high', 'observed', ev));
  }

  // ---- Conclusão sobre renderização ----
  let rendering: ArchitectureReport['rendering'] = 'unknown';
  let conf: Confidence = 'low'; let basis: Detection['basis'] = 'needs_validation'; let why = 'Nenhuma evidência suficiente para classificar a renderização.';
  if (candidates.length === 1) ({ r: rendering, conf, basis, why } = candidates[0]);
  else if (candidates.length > 1) {
    rendering = 'hybrid'; conf = 'medium'; basis = 'needs_validation';
    why = `Mais de um modelo de renderização detectado (${candidates.map((x) => x.r).join(', ')}); possivelmente múltiplas aplicações.`;
  }
  if (rendering === 'unknown' && srv.length) { rendering = 'api_only'; conf = 'medium'; basis = 'inferred'; why = 'Apenas servidor de API detectado, sem frontend.'; }

  return { rendering, renderingConfidence: conf, renderingBasis: basis, summary: why, detections: d, monorepo, externalHosts: externalHosts(texts) };
}

/** Hostnames externos citados em literais de código (sem caminho, sem query). Subdomínios de projeto Supabase são mascarados. */
function externalHosts(texts: Map<string, string>): { host: string; files: number }[] {
  const count = new Map<string, Set<string>>();
  for (const [file, text] of texts) {
    if (!CODE.test(file) || isTestPath(file)) continue;
    for (const m of text.matchAll(/['"`]https:\/\/([a-z0-9][a-z0-9.-]{1,120}\.[a-z]{2,24})(?=[/:'"`?])/gi)) {
      let host = m[1].toLowerCase();
      if (/\.supabase\.(co|in)$/.test(host)) host = '*.supabase.co';
      if (/^(localhost|127\.|example\.|www\.w3\.org$)/.test(host) || host.endsWith('.example.com')) continue;
      (count.get(host) ?? count.set(host, new Set()).get(host)!).add(file);
    }
  }
  return [...count.entries()].map(([host, s]) => ({ host, files: s.size })).sort((a, b) => b.files - a.files || a.host.localeCompare(b.host)).slice(0, 30);
}
