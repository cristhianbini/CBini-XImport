/**
 * Fila em memória para importações em segundo plano.
 * Decisão (ADR D14): polling + fila em processo é proporcional à 0.3 (um operador, um processo, 0,75 vCPU).
 * Concorrência padrão = 1 para não disputar CPU/RAM com o restante do container.
 * O estado durável fica na tabela `imports`; se o processo cair, `recoverInterruptedImports` marca as pendentes como falha.
 */
export class ImportQueue {
  private readonly max: number;
  private running = 0;
  private readonly waiting: (() => Promise<unknown>)[] = [];
  private readonly keys = new Map<string, number>();
  private idle: (() => void)[] = [];

  constructor(maxConcurrent: number) { this.max = Math.max(1, Math.floor(maxConcurrent)); }

  /** importId de uma importação em andamento com a mesma chave (origem/arquivo), se houver. */
  inFlight(key: string): number | undefined { return this.keys.get(key); }

  get size(): { running: number; waiting: number } { return { running: this.running, waiting: this.waiting.length }; }

  enqueue(key: string, importId: number, job: () => Promise<unknown>): void {
    this.keys.set(key, importId);
    this.waiting.push(async () => {
      try { await job(); } catch { /* falha já registrada no banco/auditoria pelo pipeline */ } finally { this.keys.delete(key); }
    });
    this.pump();
  }

  private pump(): void {
    while (this.running < this.max && this.waiting.length) {
      const next = this.waiting.shift()!;
      this.running++;
      void next().finally(() => { this.running--; this.pump(); });
    }
    if (this.running === 0 && this.waiting.length === 0) { const w = this.idle; this.idle = []; for (const f of w) f(); }
  }

  /** Aguarda a fila esvaziar (usado no encerramento e em testes). */
  drain(): Promise<void> {
    if (this.running === 0 && this.waiting.length === 0) return Promise.resolve();
    return new Promise((resolve) => { this.idle.push(resolve); });
  }
}
