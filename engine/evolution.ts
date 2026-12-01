/**
 * Engenharia Evolutiva — planejamento DETERMINÍSTICO de uma solicitação (bug, melhoria, nova função…) em missão.
 * Reaproveita o motor de missões: mesmas tarefas, sessões, transições, aprovações e journal (nada duplicado).
 *
 * O plano codifica a proteção da produção (o agente NUNCA altera o sistema publicado):
 *   análise → planejamento (aprovação) → desenvolvimento isolado → testes → preview → aprovação humana →
 *   atualização controlada (backup + rollback) → validação pós-implantação.
 * Etapas que dependem de sandbox, preview ou implantação controlada ficam BLOQUEADAS até esses recursos existirem.
 */
import type { TeamMode } from './types.ts';
import { sessionsFor, type MissionDraft, type TaskDraft } from './missions.ts';
import type { AgentRoleId } from './types.ts';
import type { Tool } from './agents.ts';

export const EVOLUTION_CATEGORIES = {
  bug: 'Correção de bug', visual: 'Alteração visual', feature: 'Nova funcionalidade', ux: 'Melhoria de UX/UI', performance: 'Desempenho',
  security: 'Segurança', dependencies: 'Atualização de dependências', reports: 'Relatórios e dashboards', integration: 'Integração externa',
  business_rule: 'Regra de negócio', database: 'Banco de dados',
} as const;
export type EvolutionCategory = keyof typeof EVOLUTION_CATEGORIES;
export type BaselineKind = 'imported' | 'adapted' | 'homologated' | 'published' | 'development';

export interface Divergence { status: 'aligned' | 'diverged' | 'unknown'; message: string; added?: number; removed?: number; modified?: number }

const BLOCK = {
  sandbox: 'Requer cópia de trabalho/sandbox isolado (D5), ainda não aprovado nem implementado.',
  preview: 'Requer preview privado em origem separada (sandbox D5).',
  release: 'Requer implantação controlada pelo XImport (backup + rollback), prevista para versão futura.',
};

export function planEvolution(req: { title: string; category: EvolutionCategory; priority: 'low' | 'normal' | 'high' | 'critical' },
  opts: { mode: TeamMode; baseKind: BaselineKind | null; divergence: Divergence; sandboxAvailable?: boolean; customGroups?: AgentRoleId[][] }): MissionDraft {
  const sb = !!opts.sandboxAvailable;
  const tasks: Omit<TaskDraft, 'session'>[] = [];
  let n = 0;
  const add = (role: AgentRoleId, title: string, description: string, o: { approval?: boolean; tools: Tool[]; block?: keyof typeof BLOCK | null; deps?: string[]; effort?: TaskDraft['effort']; phase: number; phaseTitle: string }) => {
    const key = `T${String(++n).padStart(2, '0')}`;
    const blocked = o.block && !(o.block === 'sandbox' && sb);
    tasks.push({ key, planStep: null, title, description, role, dependsOn: o.deps ?? (tasks.length ? [tasks[tasks.length - 1].key] : []), requiresApproval: !!o.approval, effort: o.effort ?? 'M', tools: o.tools,
      state: blocked ? 'blocked' : 'pending', blockedReason: blocked ? BLOCK[o.block!] : null, phase: o.phase, phaseTitle: o.phaseTitle });
    return key;
  };
  const c = req.category;
  const baseNote = opts.baseKind ? `Base: versão "${opts.baseKind}".` : 'Base não definida.';
  const divNote = opts.divergence.status === 'aligned' ? '' : ` Atenção: ${opts.divergence.message}`;

  const t1 = add('analyst', 'Entender a solicitação e o estado atual', `Reproduzir/compreender "${req.title}" a partir da memória do projeto e da versão-base, sem alterar nada. ${baseNote}${divNote}`.trim(), { tools: ['read:analysis', 'read:snapshot', 'write:memory'], phase: 1, phaseTitle: 'Análise', deps: [] });
  const pre: string[] = [t1];
  if (c === 'security' || c === 'integration' || c === 'dependencies') {
    pre.push(add('security', c === 'dependencies' ? 'Avaliar changelogs, vulnerabilidades e compatibilidade das atualizações' : 'Análise de risco e de credenciais envolvidas', 'Registrar riscos, segredos necessários (somente nomes) e controles exigidos.', { tools: ['read:analysis', 'read:snapshot', 'write:memory'], phase: 1, phaseTitle: 'Análise', deps: [t1], effort: 'S' }));
  }
  if (c === 'database' || c === 'business_rule') {
    pre.push(add('database', 'Plano de compatibilidade de dados e recuperação', 'Migração em etapas compatíveis (expandir → migrar → contrair), backup verificado antes, script de reversão e critério de validação. Reverter só o código nem sempre basta.', { approval: true, tools: ['read:analysis', 'read:snapshot', 'write:memory'], phase: 1, phaseTitle: 'Análise', deps: [t1], effort: 'M' }));
  }
  const plan = add('architect', 'Planejar a mudança e avaliar o impacto', 'Escopo, arquivos e módulos afetados, riscos, critérios de aceite e estratégia de rollback. Requer aprovação do operador antes de qualquer desenvolvimento.', { approval: true, tools: ['read:analysis', 'write:memory'], phase: 2, phaseTitle: 'Planejamento', deps: pre, effort: 'S' });
  const dev = add('developer', 'Implementar em cópia de trabalho isolada', 'Branch própria da missão a partir da versão-base; um agente por arquivo; diff revisável. Nunca altera o sistema publicado.', { tools: ['read:analysis', 'read:snapshot', 'write:memory', 'write:workcopy'], block: 'sandbox', phase: 3, phaseTitle: 'Desenvolvimento isolado', deps: [plan] });
  const qa = add('quality', 'Testes de regressão e evidências', 'Executar testes no sandbox e registrar evidências reproduzíveis.', { tools: ['read:analysis', 'write:memory', 'exec:sandbox'], block: 'sandbox', phase: 4, phaseTitle: 'Testes', deps: [dev] });
  const gates = [qa];
  if (c === 'visual' || c === 'ux' || c === 'reports') gates.push(add('quality', 'Comparação visual antes/depois', 'Capturas do preview (desktop e mobile) comparadas à versão publicada.', { tools: ['read:analysis', 'write:memory', 'exec:sandbox'], block: 'preview', phase: 4, phaseTitle: 'Testes', deps: [dev], effort: 'S' }));
  if (c === 'performance') gates.push(add('quality', 'Medição de desempenho antes/depois', 'Mesma carga, mesmas métricas, na versão-base e na nova versão.', { tools: ['read:analysis', 'write:memory', 'exec:sandbox'], block: 'sandbox', phase: 4, phaseTitle: 'Testes', deps: [dev], effort: 'S' }));
  if (['security', 'integration', 'dependencies', 'database'].includes(c) || req.priority === 'critical') gates.push(add('security', 'Revisão de segurança do diff', 'Revisar o diff, permissões e segredos antes do preview.', { approval: true, tools: ['read:analysis', 'write:memory'], phase: 4, phaseTitle: 'Testes', deps: [dev], effort: 'S' }));
  const prev = add('deployment', 'Preview privado e aprovação humana', 'Publicar a nova versão SOMENTE no preview privado; o operador aprova ou recusa.', { approval: true, tools: ['read:analysis', 'write:memory', 'plan:infra'], block: 'preview', phase: 5, phaseTitle: 'Preview e aprovação', deps: gates, effort: 'S' });
  const rel = add('deployment', 'Atualização controlada da produção', 'Backup verificado, migração de dados (se houver) conforme plano, troca de versão e rollback testado. A versão anterior continua no ar até a troca.', { approval: true, tools: ['read:analysis', 'write:memory', 'plan:infra'], block: 'release', phase: 6, phaseTitle: 'Atualização controlada', deps: [prev], effort: 'M' });
  add('quality', 'Validação pós-implantação', 'Health check, fluxos críticos, integridade dos dados e registro da nova versão como "publicada".', { tools: ['read:analysis', 'write:memory'], block: 'release', phase: 7, phaseTitle: 'Validação', deps: [rel], effort: 'S' });

  const used = [...new Set(tasks.map((t) => t.role))];
  const sessions = sessionsFor(opts.mode, used, opts.customGroups);
  const sessionOf = (r: AgentRoleId) => sessions.find((s) => s.roles.includes(r))!.index;
  return { mode: opts.mode, sessions, tasks: tasks.map((t) => ({ ...t, session: sessionOf(t.role) })) };
}

/** Divergência entre a base escolhida e a versão publicada conhecida. Sem publicação registrada, é "desconhecida". */
export function assessDivergence(base: { kind: BaselineKind; snapshotId: number } | null, published: { snapshotId: number } | null, diff: { added: number; removed: number; modified: number } | null): Divergence {
  if (!base) return { status: 'unknown', message: 'Nenhuma versão-base selecionada.' };
  if (!published) return { status: 'unknown', message: 'Não há versão publicada registrada: não é possível confirmar que a base corresponde ao sistema em produção.' };
  if (base.snapshotId === published.snapshotId) return { status: 'aligned', message: 'A base é a versão publicada registrada.' };
  if (diff && diff.added + diff.removed + diff.modified === 0) return { status: 'aligned', message: 'A base tem conteúdo idêntico à versão publicada.', ...diff };
  return { status: 'diverged', message: `A base difere da versão publicada (${diff?.added ?? '?'} adicionado(s), ${diff?.removed ?? '?'} removido(s), ${diff?.modified ?? '?'} alterado(s)). Confirme a base antes de desenvolver.`, ...(diff ?? {}) };
}
