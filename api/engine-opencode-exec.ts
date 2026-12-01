/**
 * Adaptador de EXECUÇÃO OpenCode (EngineProvider), validado contra a especificação OpenAPI oficial
 * (https://opencode.ai/docs/openapi.json, consultada em 2026-12-01; rotas marcadas experimentais):
 *   POST /api/session {title, model:{id, providerID}, location:{directory}, permissions:[{action, resource, effect}]} → {data:{id}}
 *   POST /api/session/{id}/prompt {text} → {data}
 *   GET  /api/event (SSE: event + data JSON V2Event{type, data:{sessionID,…}})
 *        session.step.ended{tokens:{input,output,reasoning,cache:{read,write}}, cost} · session.usage.recorded{tokens,cost}
 *        session.text.ended{text, ordinal} · permission.asked{id, action, resources}
 *        session.execution.succeeded | failed{error:{message}} | interrupted{reason}
 *   POST /api/session/{id}/permission/{requestID}/reply {decision: once|always|reject}
 *   POST /api/session/{id}/interrupt
 * NÃO é registrado por padrão: só quando XIMPORT_ENGINE_EXECUTION=enabled (após aprovação). Aponte SEMPRE para uma
 * instância OpenCode dedicada ao XImport, com chave de API do operador (nunca assinatura pessoal).
 */
import type { EngineEvent, EngineProvider, EngineStatus, EngineTask, ModelInfo } from '../engine/types.ts';
import { buildPrompt, parseArtifacts } from '../engine/prompt.ts';
import { fetchOpenCodeModels, validateBaseUrl } from './engine-opencode.ts';

export interface OpenCodeOptions { baseUrl: string; authEnv?: string | null; directory: string; fetchImpl?: typeof fetch }

/** Nega TODAS as ferramentas na sessão (somente leitura de contexto enviado no prompt). */
export const DENY_ALL = [{ action: '*', resource: '*', effect: 'deny' as const }];

export class OpenCodeEngine implements EngineProvider {
  private readonly base: string;
  private readonly opts: OpenCodeOptions;
  private readonly f: typeof fetch;
  private readonly prompts = new Map<string, string>();
  private readonly pendingPermission = new Map<string, string>();

  constructor(opts: OpenCodeOptions) {
    this.opts = opts; this.base = validateBaseUrl(opts.baseUrl); this.f = opts.fetchImpl ?? fetch;
    if (!opts.directory.startsWith('/')) throw new Error('Diretório da sessão OpenCode deve ser absoluto.');
  }

  private headers(json = true): Record<string, string> {
    const h: Record<string, string> = json ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'text/event-stream' };
    const secret = this.opts.authEnv ? process.env[this.opts.authEnv] : undefined;
    if (this.opts.authEnv && !secret) throw new Error(`Variável ${this.opts.authEnv} não definida.`);
    if (secret) h.authorization = `Bearer ${secret}`;
    return h;
  }
  private async post(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    const res = await this.f(`${this.base}${path}`, { method: 'POST', headers: this.headers(), body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: signal ?? AbortSignal.timeout(15_000) });
    if (!res.ok && res.status !== 204) throw new Error(`OpenCode ${path} respondeu HTTP ${res.status}`);
    return res.status === 204 ? null : res.json();
  }

  async status(): Promise<EngineStatus> { return { id: 'opencode', available: true }; }
  async listModels(): Promise<ModelInfo[]> { return (await fetchOpenCodeModels(this.base, this.opts.authEnv ?? null)).map((m) => m.info); }

  async start(task: EngineTask): Promise<{ taskId: string }> {
    const r = await this.post('/api/session', { title: `XImport ${task.id}`, model: { id: task.model.model, providerID: task.model.provider }, location: { directory: this.opts.directory }, permissions: DENY_ALL }) as { data?: { id?: string } };
    const id = r?.data?.id;
    if (!id) throw new Error('OpenCode não retornou o id da sessão.');
    this.prompts.set(id, buildPrompt(task));
    return { taskId: id };
  }

  /** Abre o SSE ANTES de enviar o prompt (nenhum evento se perde) e traduz eventos V2 para EngineEvent. */
  async *events(taskId: string, signal?: AbortSignal): AsyncIterable<EngineEvent> {
    const res = await this.f(`${this.base}/api/event`, { headers: this.headers(false), signal, redirect: 'error' });
    if (!res.ok || !res.body) throw new Error(`Stream de eventos indisponível (HTTP ${res.status}).`);
    const prompt = this.prompts.get(taskId);
    if (prompt) { this.prompts.delete(taskId); await this.post(`/api/session/${encodeURIComponent(taskId)}/prompt`, { text: prompt }); }
    const at = () => new Date().toISOString();
    const texts = new Map<number, string>();
    const decoder = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buf += decoder.decode(chunk, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const frame = buf.slice(0, i); buf = buf.slice(i + 2);
        const data = frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        if (!data) continue;
        let ev: { type?: string; data?: Record<string, unknown> };
        try { ev = JSON.parse(data); } catch { continue; }
        const d = ev.data ?? {};
        if (d.sessionID !== taskId) continue;
        const tok = d.tokens as { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } } | undefined;
        switch (ev.type) {
          case 'session.step.ended': case 'session.usage.recorded':
            yield { type: 'usage', taskId, at: at(), inputTokens: (tok?.input ?? 0) + (tok?.cache?.read ?? 0) + (tok?.cache?.write ?? 0), outputTokens: (tok?.output ?? 0) + (tok?.reasoning ?? 0), costUsd: Number(d.cost ?? 0) };
            if (ev.type === 'session.step.ended') yield { type: 'progress', taskId, at: at(), step: `passo concluído (${String(d.finish ?? 'stop')})` };
            break;
          case 'session.text.ended': texts.set(Number(d.ordinal ?? texts.size), String(d.text ?? '')); break;
          case 'permission.asked':
            this.pendingPermission.set(taskId, String(d.id));
            yield { type: 'permission', taskId, at: at(), request: { tool: String(d.action ?? '?'), detail: (Array.isArray(d.resources) ? d.resources : []).join(', ').slice(0, 300) } };
            break;
          case 'session.execution.succeeded': {
            const full = [...texts.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('\n');
            const { artifacts, summary } = parseArtifacts(full);
            for (const a of artifacts) yield { type: 'artifact', taskId, at: at(), doc: a.doc, content: a.content };
            yield { type: 'finished', taskId, at: at(), outcome: 'succeeded', summary: summary.slice(0, 4000) };
            return;
          }
          case 'session.execution.failed':
            yield { type: 'finished', taskId, at: at(), outcome: 'failed', summary: String((d.error as { message?: string } | undefined)?.message ?? 'falha no motor').slice(0, 500) };
            return;
          case 'session.execution.interrupted':
            yield { type: 'finished', taskId, at: at(), outcome: 'cancelled', summary: `interrompida (${String(d.reason ?? '?')})` };
            return;
        }
      }
    }
    yield { type: 'finished', taskId, at: at(), outcome: 'failed', summary: 'Stream de eventos encerrado sem conclusão.' };
  }

  async cancel(taskId: string): Promise<void> { await this.post(`/api/session/${encodeURIComponent(taskId)}/interrupt`); }

  async answerPermission(taskId: string, approve: boolean): Promise<void> {
    const req = this.pendingPermission.get(taskId);
    if (!req) return;
    this.pendingPermission.delete(taskId);
    await this.post(`/api/session/${encodeURIComponent(taskId)}/permission/${encodeURIComponent(req)}/reply`, { decision: approve ? 'once' : 'reject', message: approve ? null : 'Negado pela política do XImport (somente leitura).' });
  }
}
