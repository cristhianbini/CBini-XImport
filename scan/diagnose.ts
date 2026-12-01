import type { ArchitectureReport, Capability, CapabilityState, DepsReport, Diagnostic, Effort, Finding, StackReport, SupabaseReport } from './types.ts';

export const RULES_VERSION = '0.4.0';

const RANK: Record<CapabilityState, number> = { not_used: 0, compatible: 1, adaptation: 2, unknown: 3, blocking: 4 };

/**
 * Regras de diagnóstico (ver docs/context.md). Estado refere-se à Modalidade A (PostgreSQL nativo, padrão estratégico).
 * `alternatives` indica o que muda em A+ (PostgREST+GoTrue) e no Supabase Self-Hosted. É análise estática, não prova.
 */
export function diagnose(stack: StackReport, deps: DepsReport, sb: SupabaseReport, findings: Finding[], arch?: ArchitectureReport): Diagnostic {
  const caps: Capability[] = [];
  const add = (c: Capability) => caps.push(c);
  const sql = sb.sql;
  const hasSchemaInRepo = sql.tables.length > 0;
  const tablesUsed = Object.keys(sb.data.tables);

  // Frontend — depende da classificação arquitetural, nunca presume SPA.
  const rendering = arch?.rendering ?? 'unknown';
  const viteSpa = stack.frameworks.some((f) => ['React', 'Vue', 'Svelte', 'Angular'].includes(f.name)) && stack.buildTool === 'vite' && (rendering === 'spa' || !arch);
  const serverRendered = rendering === 'ssr' || rendering === 'hybrid';
  const feState: CapabilityState = !stack.roles.frontend ? 'unknown' : viteSpa || rendering === 'ssg' || rendering === 'static' ? 'compatible' : serverRendered ? 'adaptation' : rendering === 'unknown' ? 'unknown' : 'adaptation';
  const RLABEL: Record<string, string> = { spa: 'SPA', ssr: 'SSR', ssg: 'SSG', hybrid: 'híbrida (SSR + cliente)', static: 'estática', api_only: 'somente API', unknown: 'não classificada' };
  add({
    id: 'frontend', label: `Frontend (${RLABEL[rendering]})`,
    state: feState,
    effort: feState === 'compatible' ? 'S' : feState === 'adaptation' ? 'M' : 'none',
    summary: !stack.roles.frontend ? 'Frontend não identificado.'
      : feState === 'compatible' ? `Aplicação ${RLABEL[rendering]} gera arquivos estáticos: pode ser servida por proxy próprio sem reescrita${rendering === 'spa' ? ' (com fallback para index.html)' : ''}.`
      : serverRendered ? `Renderização ${RLABEL[rendering]}: exige processo de servidor (Node) no destino, com build e preview isolados. ${arch?.summary ?? ''}`.trim()
      : `Modelo de renderização não confirmado. ${arch?.summary ?? ''} Validar antes de planejar a hospedagem.`.trim(),
    evidence: stack.frameworks.filter((f) => ['React', 'Vite', 'Next.js', 'Vue', 'Svelte', 'Angular'].includes(f.name)).map((f) => f.name),
    alternatives: { aplus: 'igual', selfhosted: 'igual' },
  });

  // Auth
  const authComplex = sb.auth.oauthProviders.length > 0 || sql.authTriggers.length > 0 || sql.rolesModel;
  add({
    id: 'auth', label: 'Autenticação e usuários',
    state: sb.auth.used || sql.authUsersRefs > 0 ? 'adaptation' : 'not_used',
    effort: sb.auth.used || sql.authUsersRefs > 0 ? (authComplex ? 'L' : 'M') : 'none',
    summary: sb.auth.used ? `Usa Supabase Auth (${sb.auth.methods.slice(0, 6).join(', ')}). Requer serviço de autenticação próprio e migração de usuários (decisão humana/LGPD).` : 'Sem uso de Supabase Auth detectado.',
    evidence: [...sb.auth.oauthProviders.map((p) => `OAuth: ${p}`), ...sql.authTriggers.map((t) => `trigger em auth.users: ${t}`), ...(sql.rolesModel ? ['modelo de papéis user_roles/has_role'] : [])],
    alternatives: { aplus: 'GoTrue standalone reduz o esforço (compatível com supabase-js)', selfhosted: 'compatível' },
  });

  // Dados e RLS
  const dataUsed = tablesUsed.length > 0 || sb.data.rpcs.length > 0 || hasSchemaInRepo;
  let dataState: CapabilityState = dataUsed ? 'adaptation' : 'not_used';
  let dataEffort: Effort = 'none';
  if (dataUsed) {
    dataEffort = sql.policies.length >= 20 || sb.data.rpcs.length >= 5 || sql.securityDefiner.length >= 3 ? 'L' : sql.policies.length > 0 || tablesUsed.length > 5 ? 'M' : 'S';
    if (tablesUsed.length > 0 && !hasSchemaInRepo) dataState = 'unknown';
  }
  add({
    id: 'data', label: 'Banco de dados, RLS e API de dados',
    state: dataState, effort: dataEffort,
    summary: !dataUsed ? 'Sem acesso a dados via Supabase detectado.' : dataState === 'unknown'
      ? `O código acessa ${tablesUsed.length} tabela(s), mas o schema NÃO está no repositório: é necessário um dump do banco real (acesso externo, requer aprovação).`
      : `${sql.tables.length} tabela(s), ${sql.policies.length} policy(ies) RLS, ${sql.functions.length} função(ões) SQL, ${sb.data.rpcs.length} chamada(s) RPC. Regras de RLS precisam virar autorização explícita ou policies em papéis PostgreSQL.`,
    evidence: [`${tablesUsed.length} tabelas referenciadas no código`, `${sql.files} arquivo(s) SQL`],
    alternatives: { aplus: 'PostgREST preserva .from()/RLS (esforço menor)', selfhosted: 'compatível' },
  });

  // Storage
  add({
    id: 'storage', label: 'Armazenamento de arquivos',
    state: sb.storage.used ? 'adaptation' : 'not_used', effort: sb.storage.used ? (sql.storagePolicies > 0 ? 'M' : 'S') : 'none',
    summary: sb.storage.used ? `Usa Supabase Storage (buckets: ${sb.storage.buckets.join(', ') || 'não identificados'}). Os arquivos NÃO estão no repositório; exigem migração própria.` : 'Sem uso de Storage detectado.',
    evidence: sb.storage.buckets.map((b) => `bucket ${b}`), alternatives: { aplus: 'requer substituto (storage-api não incluído)', selfhosted: 'compatível' },
  });

  // Realtime
  add({
    id: 'realtime', label: 'Realtime',
    state: sb.realtime.used ? 'adaptation' : 'not_used', effort: sb.realtime.used ? 'M' : 'none',
    summary: sb.realtime.used ? 'Usa canais/postgres_changes. Substituir por LISTEN/NOTIFY + SSE/WebSocket.' : 'Sem uso de Realtime detectado.',
    evidence: sb.realtime.files, alternatives: { aplus: 'requer substituto', selfhosted: 'compatível' },
  });

  // Edge Functions
  const nFns = sb.functions.names.length;
  add({
    id: 'functions', label: 'Edge Functions (Deno)',
    state: sb.functions.lovableAiGateway ? 'blocking' : nFns > 0 ? 'adaptation' : 'not_used',
    effort: nFns === 0 ? 'none' : nFns <= 2 ? 'S' : nFns <= 6 ? 'M' : 'L',
    summary: sb.functions.lovableAiGateway
      ? 'Usa o gateway de IA da Lovable (LOVABLE_API_KEY), sem equivalente em infraestrutura própria: exige decisão humana sobre o provedor de IA e custos.'
      : nFns > 0 ? `${nFns} função(ões) Deno a portar para serviço Node/Deno isolado.` : 'Sem Edge Functions.',
    evidence: [...sb.functions.names.map((n) => `função ${n}`), ...sb.functions.envNames.map((n) => `env ${n}`)],
    alternatives: { aplus: 'requer runtime próprio', selfhosted: 'compatível (edge-runtime)' },
  });

  // Extensões e agendamentos
  const exotic = sql.extensions.filter((e) => !['uuid-ossp', 'pgcrypto', 'plpgsql', 'pg_stat_statements'].includes(e));
  const extUsed = exotic.length > 0 || sql.cronJobs > 0 || sql.httpFromDb || sql.vault;
  add({
    id: 'extensions', label: 'Extensões, cron e chamadas a partir do banco',
    state: extUsed ? 'adaptation' : 'not_used', effort: extUsed ? (sql.cronJobs > 0 || sql.httpFromDb ? 'M' : 'S') : 'none',
    summary: extUsed ? 'Usa extensões/cron/pg_net/vault. Avaliar disponibilidade no PostgreSQL nativo ou mover a lógica para jobs.' : 'Sem extensões fora do padrão.',
    evidence: [...exotic.map((e) => `extensão ${e}`), ...(sql.cronJobs ? [`${sql.cronJobs} cron.schedule`] : []), ...(sql.httpFromDb ? ['pg_net'] : []), ...(sql.vault ? ['vault'] : [])],
    alternatives: { aplus: 'depende da extensão', selfhosted: 'compatível' },
  });

  // Segredos
  const crit = findings.filter((f) => f.category === 'secret' && f.severity === 'critical').length;
  const high = findings.filter((f) => f.category === 'secret' && f.severity === 'high').length;
  const publicKeys = findings.filter((f) => f.credentialClass === 'public_key').length;
  add({
    id: 'secrets', label: 'Credenciais e segredos (verificação heurística)',
    state: crit > 0 ? 'blocking' : high > 0 ? 'adaptation' : 'compatible', effort: crit > 0 ? 'S' : high > 0 ? 'S' : 'none',
    summary: crit > 0 ? `${crit} credencial(is) crítica(s) exposta(s) no código: rotacionar ANTES de qualquer outra etapa.` : high > 0 ? `${high} achado(s) de alta severidade sobre credenciais.` : `Nenhuma credencial privada reconhecida pelas heurísticas${publicKeys ? ` (${publicKeys} chave(s) pública(s) por design)` : ''}. Isso NÃO comprova ausência de segredos: padrões ofuscados ou desconhecidos não são detectados.`,
    evidence: [], alternatives: { aplus: 'igual', selfhosted: 'igual' },
  });

  // Dependências
  const depRisk = deps.nonRegistryDeps.length > 0 || deps.installScripts.length > 0;
  add({
    id: 'dependencies', label: 'Dependências e instalação',
    state: depRisk ? 'adaptation' : 'compatible', effort: depRisk ? 'S' : 'none',
    summary: depRisk ? 'Há scripts de ciclo de vida ou dependências fora do registro: instalar somente em sandbox, após revisão.' : 'Sem riscos estáticos evidentes. A instalação ainda deve usar --ignore-scripts em sandbox.',
    evidence: [], alternatives: { aplus: 'igual', selfhosted: 'igual' },
  });

  const overall = caps.reduce<CapabilityState>((w, c) => (RANK[c.state] > RANK[w] ? c.state : w), 'not_used');
  return {
    rulesVersion: RULES_VERSION, overall, capabilities: caps,
    limitations: [
      'Análise estática por heurísticas: pode haver falsos negativos e falsos positivos.',
      'O estado real do banco, dos usuários e dos arquivos do Supabase NÃO foi verificado (dados não estão no repositório).',
      'As migrations do repositório podem divergir do banco em produção.',
      'Nenhum código do projeto foi executado; vulnerabilidades de dependências não foram auditadas (sem npm audit; ele não seria garantia).',
      'A classificação arquitetural (SPA/SSR/híbrida) e as integrações são inferidas por evidências estáticas, com o nível de confiança indicado.',
      'Ausência de achados de segredos não significa que o projeto esteja seguro.',
      'Estimativas de esforço (S/M/L) são relativas e servem apenas para priorização.',
    ],
  };
}
