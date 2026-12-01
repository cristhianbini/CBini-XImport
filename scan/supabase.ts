import type { DepsReport, Finding, ScanFile, SupabaseReport } from './types.ts';
import { isTestPath } from './classify.ts';

const CODE_FILE = /\.(tsx?|jsx?|mjs|cjs)$/;
const uniq = (a: string[]) => [...new Set(a)].sort();
const unquote = (s: string) => s.replace(/"/g, '').toLowerCase();
const IDENT = String.raw`((?:"?[A-Za-z_]\w*"?\.)?"?[A-Za-z_]\w*"?)`;

function stripSql(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

/**
 * Detecção de dependências Supabase por heurísticas estáticas (regex, sem executar nada).
 * Limitação: não é um parser SQL/TS completo; o relatório deve ser lido com o grau de confiança informado.
 */
export function analyzeSupabase(files: ScanFile[], texts: Map<string, string>, deps: DepsReport): { report: SupabaseReport; findings: Finding[] } {
  const findings: Finding[] = [];
  const evidence: string[] = [];
  const paths = files.map((f) => f.path);

  const supaPkgs = deps.packages.filter((p) => p.supabase);
  if (supaPkgs.length) evidence.push(`dependência ${[...new Set(supaPkgs.map((p) => p.name))].join(', ')}`);
  const hasConfig = paths.includes('supabase/config.toml');
  if (hasConfig) evidence.push('supabase/config.toml');
  const migrationPaths = paths.filter((p) => /^supabase\/migrations\/.*\.sql$/i.test(p));
  if (migrationPaths.length) evidence.push(`${migrationPaths.length} migration(s) em supabase/migrations/`);
  const fnNames = uniq(paths.filter((p) => /^supabase\/functions\/[^/]+\//.test(p)).map((p) => p.split('/')[2]).filter((n) => !n.startsWith('_')));
  if (fnNames.length) evidence.push(`${fnNames.length} Edge Function(s)`);
  const generated = paths.filter((p) => /^src\/integrations\/supabase\/(client|types)\.ts$/.test(p));
  if (generated.length) evidence.push('src/integrations/supabase/ (cliente gerado)');

  const authMethods: string[] = []; const oauth: string[] = []; const authFiles: string[] = [];
  const tables: Record<string, number> = {}; const rpcs: string[] = []; let dataFiles = 0;
  const buckets: string[] = []; let storageUsed = false;
  const rtFiles: string[] = [];
  const invoked: string[] = [];
  const denoEnv: string[] = []; const remoteImports: string[] = [];
  let lovableAi = false; let hardcodedUrl = false;

  for (const [file, text] of texts) {
    if (!CODE_FILE.test(file)) continue;
    const inFunctions = file.startsWith('supabase/functions/');
    const touchesSupabase = /supabase/i.test(text);
    if (inFunctions) {
      for (const m of text.matchAll(/Deno\.env\.get\(\s*['"`]([A-Za-z_]\w*)['"`]/g)) denoEnv.push(m[1]);
      for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*)['"]((?:npm:|jsr:|https?:\/\/)[^'"]+)['"]/g)) remoteImports.push(m[1].replace(/^(https?:\/\/[^/]+).*/, '$1').replace(/^((?:npm|jsr):@?[^@/]+(?:\/[^@/]+)?).*/, '$1'));
      if (/ai\.gateway\.lovable\.dev|LOVABLE_API_KEY/.test(text)) lovableAi = true;
    }
    if (!touchesSupabase && !inFunctions) continue;

    let usesAuth = false;
    for (const m of text.matchAll(/\.auth\s*\.\s*(?:admin\s*\.\s*)?(\w+)\s*\(/g)) { authMethods.push(m[1]); usesAuth = true; }
    for (const m of text.matchAll(/signInWithOAuth\(\s*\{[^}]{0,200}?provider\s*:\s*['"`](\w+)['"`]/g)) oauth.push(m[1]);
    if (usesAuth) authFiles.push(file);

    let fileUsesData = false;
    for (const m of text.matchAll(/(?<!\.storage\s*)\.from\(\s*['"`]([A-Za-z_]\w*)['"`]\s*\)/g)) { tables[m[1]] = (tables[m[1]] ?? 0) + 1; fileUsesData = true; }
    for (const m of text.matchAll(/\.rpc\(\s*['"`]([A-Za-z_]\w*)['"`]/g)) { rpcs.push(m[1]); fileUsesData = true; }
    if (fileUsesData) dataFiles++;

    for (const m of text.matchAll(/\.storage\s*\.from\(\s*['"`]([\w.-]+)['"`]/g)) { buckets.push(m[1]); storageUsed = true; }
    if (/\.channel\(\s*['"`]|postgres_changes|\.removeChannel\(/.test(text)) rtFiles.push(file);
    for (const m of text.matchAll(/\.functions\s*\.\s*invoke\(\s*['"`]([\w-]+)['"`]/g)) invoked.push(m[1]);
    for (const m of text.matchAll(/\/functions\/v1\/([\w-]+)/g)) invoked.push(m[1]);
    if (/https:\/\/[a-z0-9]{20}\.supabase\.co/.test(text)) hardcodedUrl = true;
  }
  if (hardcodedUrl) findings.push({ code: 'supabase.hardcoded_url', detector: 'supabase', severity: 'low', category: 'supabase', title: 'URL do projeto Supabase embutida no código', detail: 'Precisará ser substituída pelo endpoint da infraestrutura própria.' });

  // ---- SQL ----
  // SQL de testes/fixtures/exemplos não descreve o schema do sistema.
  const sqlPaths = paths.filter((p) => p.toLowerCase().endsWith('.sql') && !isTestPath(p));
  const sql: SupabaseReport['sql'] = {
    files: sqlPaths.length, migrationFiles: migrationPaths.length, tables: [], rlsTables: [], policies: [], functions: [], securityDefiner: [], authTriggers: [], extensions: [],
    cronJobs: 0, httpFromDb: false, vault: false, storageBuckets: [], storagePolicies: 0, realtimeTables: [], authUidRefs: 0, authUsersRefs: 0, rolesModel: false,
  };
  for (const p of sqlPaths) {
    const raw = texts.get(p);
    if (raw === undefined) continue;
    const s = stripSql(raw);
    for (const m of s.matchAll(new RegExp(String.raw`create\s+table\s+(?:if\s+not\s+exists\s+)?${IDENT}`, 'gi'))) sql.tables.push(unquote(m[1]));
    for (const m of s.matchAll(new RegExp(String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${IDENT}\s+enable\s+row\s+level\s+security`, 'gi'))) sql.rlsTables.push(unquote(m[1]));
    for (const m of s.matchAll(new RegExp(String.raw`create\s+policy\s+("[^"]{1,120}"|\w+)\s+on\s+${IDENT}`, 'gi'))) {
      const table = unquote(m[2]);
      sql.policies.push({ name: m[1].replace(/"/g, ''), table });
      if (table === 'storage.objects') sql.storagePolicies++;
    }
    for (const m of s.matchAll(new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+${IDENT}\s*\(`, 'gi'))) {
      const name = unquote(m[1]);
      sql.functions.push(name);
      const rest = s.slice(m.index! + m[0].length, m.index! + 6000);
      const next = rest.search(/\bcreate\s+(?:or\s+replace\s+)?(?:function|trigger|table|policy|type|view)\b/i);
      if (/security\s+definer/i.test(next >= 0 ? rest.slice(0, next) : rest)) sql.securityDefiner.push(name);
    }
    for (const m of s.matchAll(/create\s+(?:or\s+replace\s+)?trigger\s+("?\w+"?)[\s\S]{0,300}?\bon\s+auth\.users/gi)) sql.authTriggers.push(unquote(m[1]));
    for (const m of s.matchAll(/create\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)"?/gi)) sql.extensions.push(m[1].toLowerCase());
    sql.cronJobs += (s.match(/\bcron\.schedule\s*\(/gi) ?? []).length;
    if (/\bnet\.http_(get|post|delete)\b/i.test(s)) sql.httpFromDb = true;
    if (/\bvault\.(create_secret|decrypted_secrets|secrets)\b/i.test(s)) sql.vault = true;
    for (const m of s.matchAll(/insert\s+into\s+storage\.buckets[^;]*?values\s*\(\s*'([^']{1,100})'/gi)) sql.storageBuckets.push(m[1]);
    for (const m of s.matchAll(/alter\s+publication\s+supabase_realtime\s+add\s+table\s+(?:only\s+)?([\w."]+)/gi)) sql.realtimeTables.push(unquote(m[1]));
    sql.authUidRefs += (s.match(/\bauth\.(uid|jwt|role)\s*\(\)/gi) ?? []).length;
    sql.authUsersRefs += (s.match(/\bauth\.users\b/gi) ?? []).length;
    if (/\buser_roles\b/i.test(s) && /\bhas_role\b|\bapp_role\b/i.test(s)) sql.rolesModel = true;
  }
  for (const k of ['tables', 'rlsTables', 'functions', 'securityDefiner', 'authTriggers', 'extensions', 'storageBuckets', 'realtimeTables'] as const) sql[k] = uniq(sql[k]);
  // schemas internos do Supabase não contam como "tabelas do aplicativo"
  sql.tables = sql.tables.filter((t) => !/^(auth|storage|realtime|vault|extensions|supabase_functions)\./.test(t));

  const noJwt: string[] = [];
  const cfg = texts.get('supabase/config.toml') ?? '';
  for (const m of cfg.matchAll(/\[functions\.([\w-]+)\][^[]*?verify_jwt\s*=\s*false/g)) noJwt.push(m[1]);
  const projectIdPresent = /^\s*project_id\s*=\s*"[^"]+"/m.test(cfg);
  if (noJwt.length) findings.push({ code: 'supabase.function_no_jwt', detector: 'supabase', severity: 'medium', category: 'supabase', title: `Edge Function(s) sem verificação de JWT: ${uniq(noJwt).join(', ')}`, file: 'supabase/config.toml', recommendation: 'Garantir autenticação/validação própria na função equivalente.' });
  const norm = (t: string) => t.replace(/^public\./, '');
  const rlsSet = new Set(sql.rlsTables.map(norm));
  if (sql.tables.some((t) => !rlsSet.has(norm(t)))) {
    findings.push({ code: 'supabase.table_without_rls', detector: 'supabase', severity: 'medium', category: 'supabase', title: 'Há tabelas sem RLS habilitado nas migrations', detail: 'Na infraestrutura própria a autorização precisa ser explícita; revisar tabela a tabela.' });
  }
  if (sql.securityDefiner.length) findings.push({ code: 'supabase.security_definer', detector: 'supabase', severity: 'info', category: 'supabase', title: `${sql.securityDefiner.length} função(ões) SECURITY DEFINER`, detail: 'Contêm regras de negócio/autorização que devem ser preservadas ou reescritas.' });

  const detected = evidence.length > 0 || Object.keys(tables).length > 0 || authMethods.length > 0;
  const strong = (supaPkgs.length > 0 ? 1 : 0) + (hasConfig ? 1 : 0) + (generated.length ? 1 : 0) + (migrationPaths.length ? 1 : 0);
  const report: SupabaseReport = {
    detected, confidence: !detected ? 'none' : strong >= 2 ? 'high' : strong === 1 ? 'medium' : 'low', evidence, projectIdPresent,
    generatedClientFiles: generated,
    auth: { used: authMethods.length > 0, methods: uniq(authMethods), oauthProviders: uniq(oauth), files: uniq(authFiles) },
    data: { tables, rpcs: uniq(rpcs), files: dataFiles },
    storage: { used: storageUsed || sql.storageBuckets.length > 0, buckets: uniq([...buckets, ...sql.storageBuckets]) },
    realtime: { used: rtFiles.length > 0 || sql.realtimeTables.length > 0, files: uniq(rtFiles) },
    functions: { names: fnNames, invokedFromClient: uniq(invoked), envNames: uniq(denoEnv), lovableAiGateway: lovableAi, remoteImports: uniq(remoteImports), noJwtVerification: uniq(noJwt) },
    sql,
  };
  return { report, findings };
}
