/**
 * Executor de tarefas de engenharia — independente do provedor (OpenCode, outro, ou motor sintético nos testes).
 *
 * Garantias:
 *  - Orçamento: ao ultrapassar tokens ou custo, cancela no provedor e encerra como budget_exceeded.
 *  - Timeout: encerra como timeout e cancela no provedor.
 *  - Cancelamento pelo operador (AbortSignal) → cancelled.
 *  - Permissões: NEGADAS por padrão (não há aprovação interativa de ferramentas nesta versão); cada pedido vira evento.
 *  - Entregáveis só são aceitos para documentos de memória conhecidos e com tamanho limitado.
 * Nada aqui acessa rede ou disco: persistência e transporte são responsabilidade de quem chama (callbacks).
 */
import type { EngineEvent, EngineProvider, EngineTask } from './types.ts';
import { MEMORY_DOCS } from './memory.ts';

export type RunState = 'succeeded' | 'failed' | 'cancelled' | 'budget_exceeded' | 'timeout';
export interface RunResult { state: RunState; tokensIn: number; tokensOut: number; costUsd: number; summary: string | null; artifacts: { doc: string; content: string }[]; error: string | null; events: number }

const MAX_ARTIFACT = 200_000;

export async function runTask(provider: EngineProvider, task: EngineTask, opts: { signal?: AbortSignal; onEvent?: (e: EngineEvent) => void } = {}): Promise<RunResult> {
  const r: RunResult = { state: 'failed', tokensIn: 0, tokensOut: 0, costUsd: 0, summary: null, artifacts: [], error: null, events: 0 };
  const ctl = new AbortController();
  let stop: RunState | null = null;
  const halt = (s: RunState) => { if (!stop) { stop = s; ctl.abort(); } };
  const timer = setTimeout(() => halt('timeout'), task.budget.timeoutMs);
  const onAbort = () => halt('cancelled');
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  if (opts.signal?.aborted) halt('cancelled');
  let taskId: string | null = null;
  try {
    if (!stop) {
      ({ taskId } = await provider.start(task));
      const it = provider.events(taskId, ctl.signal)[Symbol.asyncIterator]();
      const aborted = new Promise<'aborted'>((res) => ctl.signal.addEventListener('abort', () => res('aborted'), { once: true }));
      for (;;) {
        // A leitura pendente pode rejeitar DEPOIS da interrupção (stream HTTP abortado): a rejeição é tratada aqui
        // para nunca virar 'unhandled rejection' e derrubar o processo.
        const pending = it.next(); pending.catch(() => {});
        const nx = await Promise.race([pending, aborted]);
        if (nx === 'aborted' || nx.done) break;
        const e = nx.value; r.events++;
        opts.onEvent?.(e);
        if (e.type === 'usage') {
          r.tokensIn += e.inputTokens; r.tokensOut += e.outputTokens; r.costUsd += e.costUsd ?? 0;
          const b = task.budget;
          if ((b.maxTokens && r.tokensIn + r.tokensOut > b.maxTokens) || (b.maxCostUsd && r.costUsd > b.maxCostUsd)) halt('budget_exceeded');
        } else if (e.type === 'permission') {
          await provider.answerPermission(taskId, false);
        } else if (e.type === 'artifact') {
          if ((MEMORY_DOCS as readonly string[]).includes(e.doc) && e.content.length <= MAX_ARTIFACT) r.artifacts.push({ doc: e.doc, content: e.content });
        } else if (e.type === 'finished') {
          r.summary = e.summary?.slice(0, 4000) ?? null;
          r.state = e.outcome === 'succeeded' ? 'succeeded' : e.outcome === 'cancelled' ? 'cancelled' : 'failed';
          break;
        }
        if (stop) break;
      }
      it.return?.()?.catch?.(() => {});
    }
  } catch (e) {
    r.error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    r.state = 'failed';
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
  if (stop) {
    r.state = stop;
    if (taskId) await provider.cancel(taskId).catch(() => {});
    r.artifacts = []; // execução interrompida: nenhum entregável parcial é aceito
  }
  if (r.state === 'succeeded' && !r.summary) r.summary = 'Concluída sem resumo do motor.';
  return r;
}
