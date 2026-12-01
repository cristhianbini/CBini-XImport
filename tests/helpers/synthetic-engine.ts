/**
 * Motor SINTÉTICO de testes: reproduz um roteiro de eventos. Não é IA e nunca é registrado em produção.
 * Permite provar orçamento, timeout, cancelamento, permissões negadas e entregáveis sem nenhum provedor real.
 */
import type { EngineEvent, EngineProvider, EngineStatus, EngineTask, ModelInfo } from '../../engine/types.ts';

export type Script = (task: EngineTask) => (Omit<EngineEvent, 'taskId' | 'at'> & { delayMs?: number })[] | 'hang';

export class SyntheticEngine implements EngineProvider {
  readonly started: EngineTask[] = [];
  readonly cancelled: string[] = [];
  readonly permissionAnswers: boolean[] = [];
  private readonly script: Script;
  constructor(script: Script) { this.script = script; }
  async status(): Promise<EngineStatus> { return { id: 'synthetic', available: true }; }
  async listModels(): Promise<ModelInfo[]> { return []; }
  async start(task: EngineTask) { this.started.push(task); return { taskId: `syn-${this.started.length}` }; }
  async *events(taskId: string, signal?: AbortSignal): AsyncIterable<EngineEvent> {
    const s = this.script(this.started[this.started.length - 1]);
    if (s === 'hang') { await new Promise((r) => signal?.addEventListener('abort', r, { once: true })); return; }
    for (const e of s) {
      if (signal?.aborted) return;
      if (e.delayMs) await new Promise((r) => setTimeout(r, e.delayMs));
      const { delayMs, ...ev } = e; void delayMs;
      yield { ...ev, taskId, at: new Date().toISOString() } as EngineEvent;
    }
  }
  async cancel(taskId: string) { this.cancelled.push(taskId); }
  async answerPermission(_t: string, approve: boolean) { this.permissionAnswers.push(approve); }
}
