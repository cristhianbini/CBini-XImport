/**
 * Adaptador OpenCode (somente CATÁLOGO nesta versão): GET {baseUrl}/api/model — rota documentada da API HTTP V2
 * (https://opencode.ai/docs/api, marcada como experimental). Não cria sessões nem consome créditos.
 *
 * Segurança: a URL é configurada pelo administrador; credencial opcional vem de uma VARIÁVEL DE AMBIENTE cujo nome
 * é configurado (o valor nunca é gravado). Sem redirecionamentos, com timeout e limite de tamanho da resposta.
 * O formato exato da resposta deve ser confirmado na homologação: o parser aceita as formas usuais e guarda só campos conhecidos.
 */
import type { ModelInfo } from '../engine/types.ts';

export interface CatalogEntry { modelRef: string; label: string; info: ModelInfo }
const MAX_BYTES = 2 * 1024 * 1024;

export function validateBaseUrl(raw: string): string {
  const u = new URL(raw);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Use http:// ou https://');
  if (u.username || u.password) throw new Error('Não coloque credenciais na URL; use a variável de ambiente.');
  if (u.search || u.hash) throw new Error('A URL base não pode ter query ou fragmento.');
  return u.toString().replace(/\/+$/, '');
}

export function parseModels(body: unknown): CatalogEntry[] {
  const list = Array.isArray(body) ? body : (body as Record<string, unknown>)?.data ?? (body as Record<string, unknown>)?.models ?? (body as Record<string, unknown>)?.items;
  if (!Array.isArray(list)) throw new Error('Resposta do provedor em formato desconhecido.');
  const out: CatalogEntry[] = [];
  for (const raw of list.slice(0, 2000)) {
    const m = raw as Record<string, unknown>;
    // Especificação oficial: Model.Info{id, modelID, providerID, type, name, capabilities{tools}, limit{context}, cost{input}}.
    const id = String(m.modelID ?? m.id ?? m.model ?? '').slice(0, 200);
    const provider = String(m.providerID ?? m.provider ?? (typeof m.ref === 'object' && m.ref ? (m.ref as Record<string, unknown>).providerID : '') ?? '').slice(0, 100);
    if (!id) continue;
    const caps = (m.capabilities ?? {}) as Record<string, unknown>;
    const type = String(m.type ?? 'chat');
    if (type !== 'chat') continue; // imagem/vídeo/embedding não servem como agente de engenharia
    const capabilities: ModelInfo['capabilities'] = [];
    if (caps.tools === true || caps.toolcall === true || caps.toolCall === true || m.tool_call === true) capabilities.push('tools');
    if (caps.reasoning === true || m.reasoning === true) capabilities.push('reasoning');
    const limit = (m.limit ?? m.limits ?? {}) as Record<string, unknown>;
    const ctx = Number(limit.context ?? m.contextWindow ?? 0) || undefined;
    if (ctx && ctx >= 200_000) capabilities.push('long_context');
    const cost = (m.cost ?? {}) as Record<string, unknown>;
    const input = Number(cost.input ?? NaN);
    const costTier: ModelInfo['costTier'] = Number.isFinite(input) ? (input >= 5 ? 'high' : input >= 1 ? 'medium' : 'low') : undefined;
    out.push({ modelRef: provider ? `${provider}/${id}` : id, label: String(m.name ?? id).slice(0, 200), info: { provider, model: id, label: String(m.name ?? id).slice(0, 200), ...(ctx ? { contextTokens: ctx } : {}), ...(costTier ? { costTier } : {}), capabilities } });
  }
  return out;
}

export async function fetchOpenCodeModels(baseUrl: string, authEnv: string | null, timeoutMs = 8000): Promise<CatalogEntry[]> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const secret = authEnv ? process.env[authEnv] : undefined;
  if (authEnv && !secret) throw new Error(`Variável de ambiente ${authEnv} não definida no servidor.`);
  if (secret) headers.Authorization = `Bearer ${secret}`;
  const res = await fetch(`${validateBaseUrl(baseUrl)}/api/model`, { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Provedor respondeu HTTP ${res.status}.`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_BYTES) throw new Error('Resposta grande demais.');
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('Resposta grande demais.');
  return parseModels(JSON.parse(text));
}
