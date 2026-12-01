import type { Capability, CredentialClass, ScanResult } from './types.ts';
import { SEVERITY_ORDER } from './types.ts';

const STATE: Record<Capability['state'], string> = { compatible: '🟢 compatível', adaptation: '🟡 requer adaptação', blocking: '🔴 bloqueante', unknown: '⚪ desconhecido', not_used: '— não utilizado' };
const CONF: Record<string, string> = { high: 'alta', medium: 'média', low: 'baixa' };
const BASIS: Record<string, string> = { observed: 'fato observado', inferred: 'inferência', needs_validation: 'depende de validação' };
const RENDER: Record<string, string> = { spa: 'SPA (renderização no cliente)', ssr: 'SSR (renderização no servidor)', ssg: 'SSG (geração estática)', hybrid: 'Híbrida (servidor + cliente)', static: 'Site estático', api_only: 'Somente API', unknown: 'Não classificada' };
const PORT: Record<string, string> = { portable: 'portável', adapt: 'adaptar', replace: 'substituir', remove: 'remover' };
const CRED: Record<CredentialClass, string> = { public_key: 'pública por design', private_secret: 'segredo privado', admin_token: 'token administrativo', example: 'exemplo/placeholder', env_reference: 'referência a variável', unknown: 'a validar' };
const ENVC: Record<string, string> = { public_client: 'pública (cliente)', secret_exposed: '⚠ sensível exposta ao cliente', server_secret: 'segredo do servidor', server_config: 'configuração do servidor' };
const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export interface ReportMeta { projectName?: string; snapshotHash?: string; snapshotCreatedAt?: string; source?: string; generatedAt?: string }

/**
 * Relatório em Markdown. Construído só a partir de ScanResult (que não contém valores de segredos).
 * A API monta o ScanResult a partir das MESMAS linhas do banco usadas pelo JSON, garantindo consistência.
 */
export function renderReport(r: ScanResult, metaOrName: ReportMeta | string = {}): string {
  const meta: ReportMeta = typeof metaOrName === 'string' ? { projectName: metaOrName } : metaOrName;
  const L: string[] = [];
  const bySev = (s: string) => r.findings.filter((f) => f.severity === s).length;
  L.push(`# Relatório de engenharia — ${meta.projectName ?? 'Projeto'}`, '', `Gerado pelo CBini XImport (regras ${r.rulesVersion}). Análise estática; nenhum código do projeto foi executado.`, '');
  if (meta.source || meta.snapshotHash) {
    L.push(...[meta.source ? `- Origem: ${meta.source}` : '', meta.snapshotHash ? `- Versão (snapshot): \`${meta.snapshotHash.slice(0, 16)}\`${meta.snapshotCreatedAt ? ` · ${meta.snapshotCreatedAt}` : ''}` : '', meta.generatedAt ? `- Relatório gerado em: ${meta.generatedAt}` : ''].filter(Boolean), '');
  }
  L.push('## Resumo', '', `- Estado geral: **${STATE[r.diagnostic.overall]}**`, `- Arquivos: ${r.stats.files} (${(r.stats.bytes / 1024).toFixed(0)} KiB)`);
  if (r.architecture) L.push(`- Arquitetura: ${RENDER[r.architecture.rendering]} — confiança ${CONF[r.architecture.renderingConfidence]} (${BASIS[r.architecture.renderingBasis]})`);
  L.push(`- Supabase: ${r.supabase.detected ? `detectado (confiança ${r.supabase.confidence})` : 'não detectado'}`, `- Lovable: ${r.stack.lovable.detected ? 'sinais detectados' : 'sem sinais claros'}`,
    `- Achados: ${r.findings.length} (crítico ${bySev('critical')}, alto ${bySev('high')}, médio ${bySev('medium')}, baixo ${bySev('low')}, info ${bySev('info')})`,
    `- Variáveis de ambiente referenciadas: ${r.env.length}`, `- Passos no plano de migração: ${r.plan.length}`, '');

  if (r.architecture) {
    const a = r.architecture;
    L.push('## Arquitetura', '', a.summary, '');
    if (a.detections.length) {
      L.push('| Componente | Tipo | Confiança | Base | Evidências |', '|---|---|---|---|---|');
      for (const d of a.detections) L.push(`| ${esc(d.label)} | ${d.kind} | ${CONF[d.confidence]} | ${BASIS[d.basis]} | ${esc(d.evidence.slice(0, 3).map((e) => `${e.file ? `\`${e.file}${e.line ? `:${e.line}` : ''}\` ` : ''}${e.detail}`).join('; '))} |`);
      L.push('');
    }
    if (a.monorepo.detected) L.push(`- Monorepositório: ${a.monorepo.tools.join(', ') || 'múltiplos manifestos'} (${a.monorepo.packages.length} pacote(s))`, '');
    if (a.externalHosts.length) L.push(`- Hosts externos citados no código: ${a.externalHosts.slice(0, 15).map((h) => `${h.host} (${h.files})`).join(', ')}`, '');
  }

  if (r.technologies?.length) {
    L.push('## Inventário de tecnologias', '', '| Tecnologia | Versão | Categoria | Pacotes | Arquivos que usam | Portabilidade | Esforço | Risco/nota |', '|---|---|---|---|---|---|---|---|');
    for (const t of r.technologies) L.push(`| ${esc(t.name)} | ${t.versions && t.versions.length > 1 ? t.versions.map((v) => `${esc(v.package)} \`${esc(v.version)}\``).join(' · ') : t.version ? `\`${esc(t.version)}\`` : '—'} | ${t.category} | ${t.components} | ${t.usedInFiles} | ${PORT[t.portability]} | ${t.effort === 'none' ? '—' : t.effort} | ${esc(t.risk ?? t.note ?? '')} |`);
    L.push('');
  }

  L.push('## Stack declarada', '', ...r.stack.frameworks.map((f) => `- ${f.name}${f.version ? ` ${f.version}` : ''} — ${f.evidence}`));
  L.push('', `- Frontend: ${r.stack.roles.frontend ? 'sim' : 'não'} · Backend: ${r.stack.roles.backend ? 'sim' : 'não'} · Bancos: ${r.stack.roles.database.join(', ') || 'nenhum identificado'}`);
  L.push(`- Linguagens (arquivos): ${Object.entries(r.stack.languages).map(([k, v]) => `${k} ${v}`).join(', ') || '—'}`, '');

  L.push('## Diagnóstico por capacidade', '', '| Capacidade | Estado (PostgreSQL nativo) | Esforço | Resumo |', '|---|---|---|---|');
  for (const c of r.diagnostic.capabilities) L.push(`| ${c.label} | ${STATE[c.state]} | ${c.effort} | ${esc(c.summary)} |`);
  const used = r.diagnostic.capabilities.filter((x) => x.state !== 'not_used' && x.alternatives);
  if (used.length) {
    L.push('', '### Alternativas de modalidade', '', '| Capacidade | PostgREST + GoTrue (A+) | Supabase Self-Hosted (B) |', '|---|---|---|');
    for (const c of used) L.push(`| ${c.label} | ${esc(c.alternatives.aplus)} | ${esc(c.alternatives.selfhosted)} |`);
  }
  if (r.supabase.detected) {
    const s = r.supabase;
    L.push('', '## Supabase', '', ...s.evidence.map((e) => `- ${e}`));
    L.push(`- Tabelas acessadas no código: ${Object.keys(s.data.tables).join(', ') || '—'}`, `- RPCs: ${s.data.rpcs.join(', ') || '—'}`, `- Buckets: ${s.storage.buckets.join(', ') || '—'}`, `- Edge Functions: ${s.functions.names.join(', ') || '—'}`);
    L.push(`- SQL: ${s.sql.files} arquivo(s), ${s.sql.tables.length} tabela(s), ${s.sql.rlsTables.length} com RLS, ${s.sql.policies.length} policies, ${s.sql.functions.length} função(ões), extensões: ${s.sql.extensions.join(', ') || '—'}`);
  }

  L.push('', '## Variáveis de ambiente (somente nomes)', '');
  if (!r.env.length) L.push('_Nenhuma variável de ambiente referenciada foi encontrada._');
  else {
    L.push('| Nome | Origem | Classificação | Em .env | Exposta ao cliente |', '|---|---|---|---|---|');
    for (const e of r.env) L.push(`| \`${e.name}\` | ${e.sources.join(', ')} | ${ENVC[e.classification] ?? '—'}${e.exampleOnly ? ' (só em exemplo)' : ''} | ${e.definedInDotenv ? 'sim' : 'não'} | ${e.clientExposed ? 'sim' : 'não'} |`);
  }

  L.push('', '## Achados', '');
  if (!r.findings.length) L.push('_Nenhum achado. Isso não comprova que o projeto esteja livre de problemas; veja as limitações._', '');
  for (const sev of SEVERITY_ORDER) {
    const list = r.findings.filter((f) => f.severity === sev);
    if (!list.length) continue;
    L.push(`### ${sev} (${list.length})`, '', ...list.map((f) => `- ${f.title}${f.credentialClass ? ` _[${CRED[f.credentialClass]}]_` : ''}${f.file ? ` — \`${f.file}${f.line ? `:${f.line}` : ''}\`` : ''}${f.recommendation ? `. ${f.recommendation}` : ''}`), '');
  }

  L.push('## Plano de migração (documento; nada é executado automaticamente)', '');
  if (!r.plan.length) L.push('_Nenhum passo gerado._');
  let phase = -1;
  for (const s of r.plan) {
    if (s.phase !== phase) { phase = s.phase; L.push('', `### Fase ${s.phase} — ${s.phaseTitle}`, ''); }
    L.push(`- [ ] **${s.id}** ${s.title} _(esforço ${s.effort}${s.requiresApproval ? ', exige aprovação humana' : ''})_ — ${s.description}`);
  }
  if (r.planNotes?.length) L.push('', '### Fases não incluídas', '', ...r.planNotes.map((n) => `- ${n}`));
  L.push('', '## Limitações', '', ...r.diagnostic.limitations.map((x) => `- ${x}`), '');
  return L.join('\n');
}
