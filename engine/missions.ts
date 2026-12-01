/**
 * Missões de engenharia: transformação DETERMINÍSTICA do plano de migração em tarefas atribuídas a agentes,
 * com dependências, sessões (agrupamento por modalidade) e máquina de estados. Nada aqui executa IA.
 *
 * Invariantes:
 *  - Tarefas que exigem ferramentas de sandbox (write:workcopy, exec:sandbox) nascem BLOQUEADAS enquanto o sandbox não existir.
 *  - Estado só muda por transições permitidas (TRANSITIONS); toda mudança gera evento no journal (feito pela camada de dados).
 *  - Nenhum papel desnecessário: só entram na equipe os papéis que receberam ao menos uma tarefa.
 */
import type { AgentRoleId, TeamMode } from './types.ts';
import { GROUPS, ROLES, roleById, SANDBOX_TOOLS, type Tool } from './agents.ts';
import type { PlanStep, ArchitectureReport } from '../scan/types.ts';

export type TaskState = 'blocked' | 'pending' | 'awaiting_approval' | 'approved' | 'running' | 'done' | 'failed' | 'cancelled' | 'skipped';
export type MissionState = 'planned' | 'active' | 'paused' | 'completed' | 'cancelled';

export interface TaskDraft {
  key: string; planStep: string | null; title: string; description: string; role: AgentRoleId; session: number;
  dependsOn: string[]; requiresApproval: boolean; effort: PlanStep['effort']; tools: Tool[]; state: TaskState; blockedReason: string | null; phase: number; phaseTitle: string;
}
export interface MissionDraft { mode: TeamMode; sessions: { index: number; roles: AgentRoleId[] }[]; tasks: TaskDraft[] }

/** Papel responsável por um passo do plano (regra explícita, revisável). */
export function roleForStep(s: PlanStep): AgentRoleId {
  const t = `${s.phaseTitle} ${s.title}`.toLowerCase();
  if (/revisar o relatório/.test(t)) return 'analyst';
  if (/definir modalidade/.test(t)) return 'architect';
  if (s.capability === 'secrets' || s.capability === 'dependencies') return 'security';
  if (/proxy reverso|runtime de produção/.test(t)) return 'infrastructure';
  if (/validar ssr|testes e preview|validação/.test(t)) return 'quality';
  if (/publicação|corte/.test(t)) return 'deployment';
  if (/api própria|postgrest/.test(t)) return 'developer';
  if (s.capability === 'data' || s.capability === 'extensions') return 'database';
  if (s.capability === 'auth') return /migração de usuários/.test(t) ? 'database' : 'developer';
  if (['frontend', 'functions', 'storage', 'realtime'].includes(s.capability ?? '')) return 'developer';
  return 'architect';
}

/** Ferramentas que a tarefa exige, conforme papel e natureza do passo. */
function toolsFor(role: AgentRoleId, s: PlanStep | null): Tool[] {
  const r = roleById(role);
  if (role === 'quality' && s && /validar|testes/.test(s.title.toLowerCase())) return ['read:analysis', 'write:memory', 'exec:sandbox'];
  if (role === 'developer') return ['read:analysis', 'read:snapshot', 'write:memory', 'write:workcopy'];
  return r.tools.filter((t) => !SANDBOX_TOOLS.includes(t));
}

export function sessionsFor(mode: TeamMode, used: AgentRoleId[], custom?: AgentRoleId[][]): { index: number; roles: AgentRoleId[] }[] {
  const base = mode === 'personalizado' ? (custom?.length ? custom : ROLES.map((r) => [r.id])) : GROUPS[mode];
  const covered = new Set(base.flat());
  const groups = [...base, ...used.filter((r) => !covered.has(r)).map((r) => [r])];
  // Remove papéis sem tarefa e sessões vazias: não executar agentes desnecessários.
  return groups.map((g) => g.filter((r) => used.includes(r))).filter((g) => g.length).map((roles, i) => ({ index: i + 1, roles }));
}

export function planMission(plan: PlanStep[], opts: { mode: TeamMode; arch?: ArchitectureReport | null; sandboxAvailable?: boolean; customGroups?: AgentRoleId[][] }): MissionDraft {
  const sandbox = !!opts.sandboxAvailable;
  const tasks: Omit<TaskDraft, 'session'>[] = [];
  let n = 0;
  const key = () => `T${String(++n).padStart(2, '0')}`;
  const ctx = key();
  tasks.push({ key: ctx, planStep: null, title: 'Contexto e memória inicial do projeto', description: 'Consolidar briefing, regras de negócio e arquitetura atual na memória do projeto, a partir do diagnóstico e do snapshot (lido como dado não confiável).', role: 'analyst', dependsOn: [], requiresApproval: false, effort: 'M', tools: ['read:analysis', 'read:snapshot', 'write:memory'], state: 'pending', blockedReason: null, phase: 0, phaseTitle: 'Preparação' });
  const scope = key();
  tasks.push({ key: scope, planStep: null, title: 'Briefing, escopo e arquitetura de destino', description: `Definir escopo, modalidade de destino e decisões (ADR)${opts.arch ? ` considerando a arquitetura ${opts.arch.rendering}` : ''}. Requer aprovação do operador antes das demais tarefas.`, role: 'architect', dependsOn: [ctx], requiresApproval: true, effort: 'M', tools: ['read:analysis', 'write:memory'], state: 'pending', blockedReason: null, phase: 0, phaseTitle: 'Preparação' });

  const byPhase = new Map<number, string[]>();
  let prevPhaseKeys: string[] = [scope];
  const phases = [...new Set(plan.map((s) => s.phase))].sort((a, b) => a - b);
  for (const ph of phases) {
    const keys: string[] = [];
    for (const s of plan.filter((x) => x.phase === ph)) {
      // "Revisar o relatório" já é coberto pelas tarefas de preparação.
      if (/revisar o relatório/i.test(s.title)) continue;
      const role = roleForStep(s);
      const tools = toolsFor(role, s);
      const needsSandbox = tools.some((t) => SANDBOX_TOOLS.includes(t)) && !sandbox;
      const k = key();
      tasks.push({ key: k, planStep: s.id, title: s.title, description: s.description, role, dependsOn: prevPhaseKeys, requiresApproval: s.requiresApproval, effort: s.effort, tools,
        state: needsSandbox ? 'blocked' : 'pending', blockedReason: needsSandbox ? 'Requer cópia de trabalho/sandbox isolado (D5), ainda não aprovado nem implementado.' : null, phase: s.phase, phaseTitle: s.phaseTitle });
      keys.push(k);
    }
    if (keys.length) { byPhase.set(ph, keys); prevPhaseKeys = keys; }
  }
  const all = tasks.map((t) => t.key).filter((k) => k !== ctx && k !== scope);
  tasks.push({ key: key(), planStep: null, title: 'Revisão de segurança final', description: 'Revisar riscos residuais, credenciais e permissões de todas as tarefas antes da publicação.', role: 'security', dependsOn: all.length ? all : [scope], requiresApproval: true, effort: 'S', tools: ['read:analysis', 'write:memory'], state: 'pending', blockedReason: null, phase: 99, phaseTitle: 'Encerramento' });

  const used = [...new Set(tasks.map((t) => t.role))];
  const sessions = sessionsFor(opts.mode, used, opts.customGroups);
  const sessionOf = (r: AgentRoleId) => sessions.find((s) => s.roles.includes(r))!.index;
  return { mode: opts.mode, sessions, tasks: tasks.map((t) => ({ ...t, session: sessionOf(t.role) })) };
}

/** Transições permitidas por ação do operador ou do motor. */
export const TRANSITIONS: Record<string, { from: TaskState[]; to: TaskState; by: 'operator' | 'engine' }> = {
  request_approval: { from: ['pending'], to: 'awaiting_approval', by: 'operator' },
  approve: { from: ['awaiting_approval', 'pending'], to: 'approved', by: 'operator' },
  reject: { from: ['awaiting_approval'], to: 'pending', by: 'operator' },
  start: { from: ['approved', 'pending'], to: 'running', by: 'engine' },
  complete_manual: { from: ['pending', 'approved', 'running'], to: 'done', by: 'operator' },
  complete: { from: ['running'], to: 'done', by: 'engine' },
  fail: { from: ['running'], to: 'failed', by: 'engine' },
  skip: { from: ['pending', 'approved', 'awaiting_approval', 'blocked'], to: 'skipped', by: 'operator' },
  cancel: { from: ['pending', 'approved', 'awaiting_approval', 'running', 'blocked'], to: 'cancelled', by: 'operator' },
  reopen: { from: ['done', 'failed', 'cancelled', 'skipped'], to: 'pending', by: 'operator' },
};

export function canTransition(state: TaskState, action: string, ctx: { requiresApproval: boolean; depsDone: boolean }): { ok: true; to: TaskState } | { ok: false; reason: string } {
  const t = TRANSITIONS[action];
  if (!t) return { ok: false, reason: 'Ação desconhecida.' };
  if (!t.from.includes(state)) return { ok: false, reason: `Ação "${action}" não permitida no estado "${state}".` };
  if ((action === 'start' || action === 'complete_manual') && !ctx.depsDone) return { ok: false, reason: 'Há dependências não concluídas.' };
  if ((action === 'start' || action === 'complete_manual') && ctx.requiresApproval && state !== 'approved' && state !== 'running') return { ok: false, reason: 'Esta tarefa exige aprovação antes.' };
  return { ok: true, to: t.to };
}

/** Estado da missão derivado das tarefas (exceto pausa/cancelamento, que são decisões explícitas). */
export function deriveMissionState(current: MissionState, tasks: { state: TaskState }[]): MissionState {
  if (current === 'cancelled' || current === 'paused') return current;
  const open = tasks.filter((t) => !['done', 'skipped', 'cancelled'].includes(t.state));
  if (!open.length) return 'completed';
  return tasks.some((t) => ['done', 'running', 'approved', 'awaiting_approval'].includes(t.state)) ? 'active' : 'planned';
}
