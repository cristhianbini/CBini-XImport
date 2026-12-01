import type { AgentRoleId, EngineProvider, EngineStatus, ModelInfo, TeamMode } from './types.ts';

/**
 * Equipe de agentes (proposta — ADR D18). Oito PAPÉIS, mas agrupados dinamicamente em poucas EXECUÇÕES:
 * a maioria das missões precisa de 2 a 4 agentes. Papéis com acesso a infraestrutura nunca recebem shell:
 * propõem planos que o executor restrito (D19) aplica após aprovação humana.
 */
export type Tool = 'read:analysis' | 'read:snapshot' | 'write:memory' | 'write:workcopy' | 'exec:sandbox' | 'plan:infra';
export interface AgentRole {
  id: AgentRoleId; name: string; short: string; mission: string; writes: 'none' | 'docs' | 'workcopy'; tier: 'light' | 'standard' | 'deep';
  responsibilities: string[]; tools: Tool[]; inputs: string[]; deliverables: string[];
}

/**
 * Ferramentas: read:analysis (diagnóstico do XImport) · read:snapshot (código importado como DADO não confiável) ·
 * write:memory (documentos de engenharia do projeto) · write:workcopy (cópia de trabalho isolada) · exec:sandbox (build/testes)
 * · plan:infra (propõe operações ao executor restrito; nunca shell). write:workcopy e exec:sandbox ficam BLOQUEADAS até o
 * sandbox (D5) ser aprovado e implementado.
 */
export const ROLES: AgentRole[] = [
  { id: 'analyst', name: 'Analista de Engenharia e Contexto', short: 'Analista', mission: 'Leitura do código (como dado), regras de negócio, inventário e memória inicial do projeto.', writes: 'docs', tier: 'standard',
    responsibilities: ['Mapear módulos, fluxos e regras de negócio', 'Consolidar o inventário de componentes', 'Escrever o contexto inicial e o handoff'], tools: ['read:analysis', 'read:snapshot', 'write:memory'],
    inputs: ['Diagnóstico e inventário do XImport', 'Snapshot (somente leitura)'], deliverables: ['briefing.md', 'business_rules.md', 'architecture.md (atual)', 'handoff.md'] },
  { id: 'architect', name: 'Arquiteto de Software', short: 'Arquiteto', mission: 'Briefing, escopo, arquitetura de destino, alternativas e roadmap.', writes: 'docs', tier: 'deep',
    responsibilities: ['Definir escopo e arquitetura de destino', 'Comparar modalidades A/A+/B', 'Registrar decisões (ADR)'], tools: ['read:analysis', 'read:snapshot', 'write:memory'],
    inputs: ['Memória do analista', 'Plano de migração'], deliverables: ['scope.md', 'decisions.md', 'migration.md (estratégia)'] },
  { id: 'database', name: 'Especialista em Banco de Dados', short: 'Banco de dados', mission: 'Modelagem, RLS, RPCs, autenticação e plano de migração de dados.', writes: 'docs', tier: 'deep',
    responsibilities: ['Converter RLS/RPC em autorização explícita', 'Planejar migração de dados e usuários (LGPD)', 'Definir validação por contagem/checksum'], tools: ['read:analysis', 'read:snapshot', 'write:memory'],
    inputs: ['Migrations e SQL do snapshot', 'Decisões do arquiteto'], deliverables: ['migration.md (dados)', 'scripts de schema propostos (na memória)'] },
  { id: 'infrastructure', name: 'Engenheiro de Infraestrutura', short: 'Infraestrutura', mission: 'Diagnóstico da VPS e plano de capacidade (sem executar comandos).', writes: 'docs', tier: 'light',
    responsibilities: ['Ler o inventário da VPS', 'Dimensionar CPU/RAM/disco', 'Propor operações nomeadas ao executor restrito'], tools: ['read:analysis', 'write:memory', 'plan:infra'],
    inputs: ['Preflight da VPS', 'Arquitetura de destino'], deliverables: ['deployment.md (capacidade)', 'ordens de operação para aprovação'] },
  { id: 'developer', name: 'Desenvolvedor Full Stack', short: 'Desenvolvedor', mission: 'Adaptação do código na cópia de trabalho, preservando regras de negócio.', writes: 'workcopy', tier: 'standard',
    responsibilities: ['Adaptar camadas de acesso, runtime e configuração', 'Preservar interface e regras de negócio', 'Comentar o porquê das adaptações (ADR)'], tools: ['read:analysis', 'read:snapshot', 'write:memory', 'write:workcopy'],
    inputs: ['Escopo e decisões aprovadas', 'Cópia de trabalho isolada'], deliverables: ['diff revisável na cópia de trabalho', 'registro no journal'] },
  { id: 'security', name: 'Auditor de Segurança', short: 'Segurança', mission: 'Segredos, permissões, isolamento e revisão de riscos das mudanças.', writes: 'docs', tier: 'deep',
    responsibilities: ['Revisar credenciais e rotações', 'Revisar diffs e permissões', 'Registrar riscos residuais'], tools: ['read:analysis', 'read:snapshot', 'write:memory'],
    inputs: ['Achados do XImport', 'Diffs da cópia de trabalho'], deliverables: ['security.md do projeto', 'parecer por tarefa'] },
  { id: 'quality', name: 'Engenheiro de Qualidade', short: 'Qualidade', mission: 'Testes, regressões e evidências de homologação.', writes: 'workcopy', tier: 'standard',
    responsibilities: ['Definir e executar testes no sandbox', 'Coletar evidências reproduzíveis', 'Bloquear entregas sem evidência'], tools: ['read:analysis', 'write:memory', 'write:workcopy', 'exec:sandbox'],
    inputs: ['Escopo', 'Build do sandbox'], deliverables: ['testing.md', 'relatório de evidências'] },
  { id: 'deployment', name: 'Especialista em Implantação', short: 'Implantação', mission: 'Plano de publicação, DNS/túnel, backup e rollback (aplicação via executor restrito).', writes: 'docs', tier: 'light',
    responsibilities: ['Planejar publicação (Tunnel ou DNS)', 'Definir backup e rollback', 'Checklist de verificação pós-publicação'], tools: ['read:analysis', 'write:memory', 'plan:infra'],
    inputs: ['Plano aprovado', 'Inventário da VPS'], deliverables: ['deployment.md', 'checklist de publicação'] },
];
export const roleById = (id: AgentRoleId) => ROLES.find((r) => r.id === id)!;
/** Ferramentas que dependem do sandbox (D5). Enquanto ele não existir, tarefas que as exigem ficam bloqueadas. */
export const SANDBOX_TOOLS: Tool[] = ['write:workcopy', 'exec:sandbox'];

/** Execuções agrupadas: cada grupo é UMA sessão de IA com os papéis combinados. */
export const GROUPS: Record<Exclude<TeamMode, 'personalizado'>, AgentRoleId[][]> = {
  economico: [['analyst', 'architect', 'database'], ['developer', 'quality'], ['security', 'infrastructure', 'deployment']],
  inteligente: [['analyst'], ['architect', 'database'], ['developer'], ['security', 'quality'], ['infrastructure', 'deployment']],
  potencia: [['analyst'], ['architect'], ['database'], ['developer'], ['security'], ['quality'], ['infrastructure'], ['deployment']],
};

/** Escolhe o modelo por papel a partir do catálogo REAL do motor (sem IDs fixos). Retorna null se o catálogo não atende. */
export function pickModel(models: ModelInfo[], tier: AgentRole['tier'], mode: Exclude<TeamMode, 'personalizado'>): ModelInfo | null {
  const usable = models.filter((m) => m.capabilities.includes('tools'));
  if (!usable.length) return null;
  const rank = (m: ModelInfo) => (m.costTier === 'high' ? 3 : m.costTier === 'medium' ? 2 : 1) + (m.capabilities.includes('reasoning') ? 0.5 : 0);
  const sorted = [...usable].sort((a, b) => rank(a) - rank(b));
  const want = mode === 'economico' ? 0 : mode === 'potencia' ? sorted.length - 1 : tier === 'deep' ? sorted.length - 1 : tier === 'light' ? 0 : Math.floor(sorted.length / 2);
  return sorted[Math.min(sorted.length - 1, Math.max(0, want))];
}

/** Motor nulo: estado honesto da 0.3.0. Nenhuma funcionalidade de IA é simulada. */
export class UnavailableEngine implements EngineProvider {
  async status(): Promise<EngineStatus> { return { id: 'none', available: false, reason: 'Motor de IA indisponível nesta versão (0.3.0): somente contratos e arquitetura.' }; }
  async listModels(): Promise<ModelInfo[]> { return []; }
  async start(): Promise<never> { throw new Error('ENGINE_UNAVAILABLE'); }
  async *events(): AsyncIterable<never> { /* nada */ }
  async cancel(): Promise<void> {}
  async answerPermission(): Promise<void> {}
}
