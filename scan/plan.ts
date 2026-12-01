import type { ArchitectureReport, Diagnostic, Effort, PlanStep, SupabaseReport } from './types.ts';

export interface PlanResult { steps: PlanStep[]; notes: string[] }

/**
 * Plano de migração/adaptação como DOCUMENTO (nada é executado).
 * Invariantes (regressões da homologação 0.3.0):
 *  - fases numeradas em sequência; fases não aplicáveis são listadas em `notes` com o motivo (nunca "pulos" silenciosos);
 *  - nenhuma tarefa de Supabase em projeto sem Supabase;
 *  - migrations (supabase/migrations/) não se confundem com o total de arquivos .sql;
 *  - SSR/híbrido ganha fase explícita de runtime de servidor.
 */
export function buildPlanDetailed(d: Diagnostic, sb: SupabaseReport, arch?: ArchitectureReport): PlanResult {
  const cap = (id: string) => d.capabilities.find((c) => c.id === id)!;
  const used = (id: string) => cap(id).state !== 'not_used';
  type Draft = Omit<PlanStep, 'id' | 'phase'>;
  const phases: { title: string; steps: Draft[] }[] = [];
  const notes: string[] = [];
  const phase = (title: string, applies: boolean, why: string, steps: () => Draft[]) => {
    if (!applies) { notes.push(`${title}: não aplicável — ${why}`); return; }
    const s = steps();
    if (s.length) phases.push({ title, steps: s });
  };
  const st = (title: string, description: string, capability: string | null, effort: Effort, requiresApproval: boolean, phaseTitle = ''): Draft => ({ title, description, capability, effort, requiresApproval, phaseTitle });
  const serverRuntime = arch?.rendering === 'ssr' || arch?.rendering === 'hybrid' || arch?.detections.some((x) => ['api-server', 'nitro', 'cf-workers'].includes(x.id));
  const migrations = sb.sql.migrationFiles ?? 0;
  const otherSql = Math.max(0, sb.sql.files - migrations);

  phase('Triagem e segurança', true, '', () => [
    st('Revisar o relatório de engenharia', 'Confirmar escopo, stack, arquitetura e limitações da análise estática.', null, 'S', true),
    ...(cap('secrets').state === 'blocking' || cap('secrets').state === 'adaptation' ? [st('Rotacionar credenciais expostas', 'Revogar e recriar as credenciais apontadas, no provedor de origem, antes de continuar.', 'secrets', 'S', true)] : []),
    ...(sb.detected ? [
      st('Definir modalidade de destino', 'PostgreSQL nativo (A, padrão), PostgREST+GoTrue (A+) ou Supabase Self-Hosted (B, exceção justificada).', null, 'S', true),
      st('Obter acesso controlado ao estado real do Supabase', 'Dump de schema/dados fornecido pelo responsável. Credenciais nunca em repositório, chat ou logs.', 'data', 'S', true),
    ] : []),
    ...(cap('dependencies').state !== 'compatible' ? [st('Revisar dependências suspeitas', 'Analisar scripts de ciclo de vida e dependências fora do registro antes de instalar.', 'dependencies', 'S', true)] : []),
  ]);

  phase('Runtime de servidor', !!serverRuntime, 'aplicação estática (SPA/SSG), sem processo de servidor detectado', () => [
    st('Definir o runtime de produção', `Arquitetura ${arch?.rendering ?? 'com servidor'}: escolher adapter/preset Node para o framework (ex.: Nitro node-server) e o gerenciador de processo.`, 'frontend', 'M', true),
    st('Adaptar server functions e rotas de servidor', 'Mapear rotas SSR, server functions e APIs; remover dependências da plataforma de origem; separar segredos de servidor das variáveis públicas.', 'frontend', 'M', false),
    st('Validar SSR no sandbox', 'Build e execução isolados; conferir renderização no servidor, hidratação, rotas de API e cabeçalhos.', 'frontend', 'M', true),
    st('Configurar proxy reverso e health check', 'Processo Node atrás do proxy com HTTPS; health check e reinício automático.', 'frontend', 'S', false),
  ]);

  phase('Schema e banco de dados', used('data'), 'nenhum acesso a banco detectado', () => [
    st('Criar PostgreSQL de staging', 'Banco e papel dedicados ao projeto, sem acesso a outros projetos.', 'data', 'S', true),
    st('Aplicar migrations em staging', migrations
      ? `Aplicar ${migrations} migration(s) de supabase/migrations/, removendo dependências dos schemas auth/storage/realtime.${otherSql ? ` Outros ${otherSql} arquivo(s) .sql (seeds, testes, scripts) exigem revisão manual e NÃO são aplicados automaticamente.` : ''}`
      : `Nenhuma migration versionada encontrada${sb.sql.files ? ` (${sb.sql.files} arquivo(s) .sql avulsos precisam de revisão)` : ''}: o schema deve vir de dump do banco real.`, 'data', cap('data').effort, true),
    ...(sb.sql.policies.length ? [st('Converter RLS em autorização explícita', `Mapear ${sb.sql.policies.length} policy(ies) e ${sb.sql.securityDefiner.length} função(ões) SECURITY DEFINER.`, 'data', 'L', false)] : []),
    ...(cap('extensions').state !== 'not_used' ? [st('Substituir extensões e cron', 'Avaliar pg_cron/pg_net/vault/extensões e mover lógica para jobs quando necessário.', 'extensions', cap('extensions').effort, false)] : []),
  ]);

  phase('Autenticação', used('auth'), 'nenhum uso de autenticação gerenciada detectado', () => [
    st('Implementar autenticação própria', 'Biblioteca madura; sessões seguras, MFA opcional, controle de papéis.', 'auth', cap('auth').effort, false),
    st('Planejar migração de usuários', 'Base legal (LGPD), tratamento de hashes de senha e fluxo de redefinição.', 'auth', 'M', true),
  ]);
  phase('API de dados', used('data') && sb.detected, sb.detected ? 'sem acesso a dados' : 'projeto sem Supabase: a API existente é preservada', () => [
    st('Construir a API própria (ou PostgREST)', 'Substituir chamadas .from()/.rpc() preservando os contratos usados pelo frontend.', 'data', cap('data').effort, false),
  ]);
  phase('Armazenamento', used('storage'), 'sem uso de storage gerenciado', () => [st('Implementar storage próprio', 'Sistema de arquivos/S3 com URLs assinadas e quotas por projeto.', 'storage', cap('storage').effort, false)]);
  phase('Funções de backend', used('functions'), 'sem Edge Functions', () => [
    st(cap('functions').state === 'blocking' ? 'Decidir provedor de IA e portar funções' : 'Portar Edge Functions', 'Reescrever como serviços isolados; revisar variáveis de ambiente e permissões.', 'functions', cap('functions').effort, cap('functions').state === 'blocking'),
  ]);
  phase('Realtime', used('realtime'), 'sem uso de Realtime', () => [st('Substituir Realtime', 'LISTEN/NOTIFY + SSE/WebSocket.', 'realtime', 'M', false)]);
  phase('Adaptação do frontend', true, '', () => [
    sb.detected
      ? st('Trocar o cliente Supabase e variáveis de ambiente', 'Preservar interface e regras; substituir apenas a camada de acesso (ex.: src/integrations/supabase).', 'frontend', 'M', false)
      : st('Ajustar variáveis de ambiente e build para o destino', 'Revisar variáveis públicas/privadas, URLs base e configuração de build; preservar interface e regras.', 'frontend', 'S', false),
  ]);
  phase('Migração de dados', sb.detected, 'nenhuma base gerenciada externa detectada', () => [
    st('Migrar dados, usuários e arquivos para staging', 'Ensaiar em staging com validação por contagem e checksum; nunca direto em produção.', 'data', 'L', true),
  ]);
  phase('Validação', true, '', () => [st('Testes e preview privado', 'Validar fluxos críticos em ambiente isolado e privado.', null, 'M', true)]);
  phase('Corte e publicação', true, '', () => [st('Publicação controlada com plano de rollback', 'Executar somente com aprovação explícita, backup recente e rollback testado.', null, 'M', true)]);

  const steps: PlanStep[] = [];
  let seq = 0;
  phases.forEach((p, i) => { for (const s of p.steps) steps.push({ ...s, id: `S${String(++seq).padStart(2, '0')}`, phase: i + 1, phaseTitle: p.title }); });
  return { steps, notes };
}

/** Compatibilidade: apenas os passos. */
export function buildPlan(d: Diagnostic, sb: SupabaseReport, arch?: ArchitectureReport): PlanStep[] {
  return buildPlanDetailed(d, sb, arch).steps;
}
