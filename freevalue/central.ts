/**
 * CBini FreeValue — License Server: LÓGICA DE REFERÊNCIA (sem rede, sem banco real, sem provedor real).
 * Será extraída para o serviço independente `licencas.cbini.com.br`. Aqui serve para fixar contratos e invariantes
 * com testes usando transações SINTÉTICAS. Nenhuma integração Stripe Live ou bancária existe neste repositório.
 *
 * Invariantes:
 *  1. Webhook só é processado após verificação de autenticidade pelo provedor (assinatura) — `verifyEvent`.
 *  2. Idempotência por eventId: o mesmo evento nunca é processado duas vezes (reentregas são normais).
 *  3. Uma solicitação gera NO MÁXIMO uma licença (emissão duplicada impossível mesmo com eventos concorrentes/repetidos).
 *  4. Valor e moeda do evento devem bater com a solicitação; modo (teste × produção) deve bater com a configuração.
 *  5. Identificadores financeiros são referências de conciliação; a credencial é a licença ASSINADA.
 *  6. Estorno/contestação reverte a contribuição (sai do mural) e aplica a política de licença configurada.
 *  7. Dados mínimos: a central recebe installationId e preferências de exibição — nunca código, diagnósticos ou credenciais do operador.
 */
import crypto from 'node:crypto';
import { signLicense, type LicensePayload } from './license.ts';
import type { Contribution } from './wall.ts';

export interface ActivationRequest {
  id: string; installationId: string; product: string; supporterId: string; amountCents: number; currency: 'BRL';
  method: 'pix_stripe' | 'card_stripe' | 'pix_bank';
  consent: Contribution['consent']; publicName: string | null;
  state: 'awaiting_payment' | 'paid' | 'reversed' | 'expired';
  providerRef: string | null; licenseId: string | null; createdAt: string;
}
export interface ProviderEvent { eventId: string; type: 'payment.succeeded' | 'payment.refunded' | 'payment.disputed'; providerRef: string; amountCents: number; currency: string; live: boolean }

export interface PaymentProvider {
  readonly id: string;
  /** Mínimo aceito pelo meio de pagamento (ex.: Pix via Stripe = 50 centavos, conforme documentação da Stripe). */
  minAmountCents(method: ActivationRequest['method']): number;
  createCharge(req: ActivationRequest): Promise<{ providerRef: string; checkout: { kind: 'redirect' | 'pix'; value: string } }>;
  /** Lança se a assinatura/autenticidade for inválida. */
  verifyEvent(rawBody: string, headers: Record<string, string>): ProviderEvent;
}

export interface Store {
  requests: Map<string, ActivationRequest>;
  byProviderRef: Map<string, string>;
  events: Set<string>;
  licenses: Map<string, { token: string; payload: LicensePayload; status: 'active' | 'revoked' }>;
  contributions: Contribution[];
  audit: { at: string; type: string; ref: string; detail?: unknown }[];
}
export const memoryStore = (): Store => ({ requests: new Map(), byProviderRef: new Map(), events: new Set(), licenses: new Map(), contributions: [], audit: [] });

export interface CentralConfig { product: string; issuer: string; kid: string; privateKey: crypto.KeyObject; live: boolean; onReversal: 'revoke' | 'keep'; now?: () => Date }

const nowIso = (c: CentralConfig) => (c.now?.() ?? new Date()).toISOString();

export async function createActivation(store: Store, provider: PaymentProvider, cfg: CentralConfig, input: Pick<ActivationRequest, 'installationId' | 'supporterId' | 'amountCents' | 'method' | 'consent' | 'publicName'>) {
  if (!/^inst_[0-9a-f-]{36}$/.test(input.installationId)) throw new Error('installationId inválido');
  if (!Number.isInteger(input.amountCents) || input.amountCents < provider.minAmountCents(input.method)) throw new Error(`Valor abaixo do mínimo deste meio de pagamento (${provider.minAmountCents(input.method)} centavos).`);
  const req: ActivationRequest = { ...input, id: `req_${crypto.randomUUID()}`, product: cfg.product, currency: 'BRL', state: 'awaiting_payment', providerRef: null, licenseId: null, createdAt: nowIso(cfg), publicName: input.consent.showName ? (input.publicName?.slice(0, 80) ?? null) : null };
  const charge = await provider.createCharge(req);
  req.providerRef = charge.providerRef;
  store.requests.set(req.id, req); store.byProviderRef.set(charge.providerRef, req.id);
  store.audit.push({ at: req.createdAt, type: 'activation.requested', ref: req.id });
  return { requestId: req.id, checkout: charge.checkout };
}

export type WebhookResult = { status: 'processed' | 'duplicate' | 'ignored'; licenseToken?: string; reason?: string };

/** Processa um webhook. Em produção roda dentro de transação serializável por providerRef (aqui: síncrono). */
export function handleWebhook(store: Store, provider: PaymentProvider, cfg: CentralConfig, rawBody: string, headers: Record<string, string>): WebhookResult {
  const ev = provider.verifyEvent(rawBody, headers); // (1) lança se não for autêntico
  if (store.events.has(ev.eventId)) return { status: 'duplicate' }; // (2)
  store.events.add(ev.eventId);
  const reqId = store.byProviderRef.get(ev.providerRef);
  const req = reqId ? store.requests.get(reqId) : undefined;
  const log = (type: string, detail?: unknown) => store.audit.push({ at: nowIso(cfg), type, ref: req?.id ?? ev.providerRef, detail });
  if (!req) { log('webhook.unknown_ref'); return { status: 'ignored', reason: 'Referência desconhecida.' }; }
  if (ev.live !== cfg.live) { log('webhook.mode_mismatch'); return { status: 'ignored', reason: 'Modo do evento difere da configuração.' }; } // (4)

  if (ev.type === 'payment.succeeded') {
    if (ev.amountCents !== req.amountCents || ev.currency.toUpperCase() !== req.currency) { log('webhook.amount_mismatch', { expected: req.amountCents, got: ev.amountCents }); return { status: 'ignored', reason: 'Valor ou moeda divergente.' }; }
    if (req.licenseId) { log('license.already_issued'); return { status: 'processed', licenseToken: store.licenses.get(req.licenseId)!.token }; } // (3)
    if (req.state !== 'awaiting_payment') return { status: 'ignored', reason: `Solicitação em estado ${req.state}.` };
    const payload: LicensePayload = { v: 1, kid: cfg.kid, licenseId: `lic_${crypto.randomUUID()}`, product: req.product, installationId: req.installationId, kind: 'freevalue', issuedAt: nowIso(cfg), expiresAt: null, displayName: req.consent.showName ? req.publicName : null, issuer: cfg.issuer };
    const token = signLicense(payload, cfg.privateKey);
    req.state = 'paid'; req.licenseId = payload.licenseId;
    store.licenses.set(payload.licenseId, { token, payload, status: 'active' });
    store.contributions.push({ id: req.id, supporterId: req.supporterId, product: req.product, amountCents: req.amountCents, currency: 'BRL', confirmedAt: payload.issuedAt, status: 'confirmed', consent: req.consent, publicName: req.publicName });
    log('license.issued', { licenseId: payload.licenseId });
    return { status: 'processed', licenseToken: token };
  }
  // (6) estorno ou contestação
  const c = store.contributions.find((x) => x.id === req.id);
  if (c) c.status = ev.type === 'payment.refunded' ? 'refunded' : 'disputed';
  req.state = 'reversed';
  if (req.licenseId && cfg.onReversal === 'revoke') store.licenses.get(req.licenseId)!.status = 'revoked';
  log(ev.type === 'payment.refunded' ? 'payment.refunded' : 'payment.disputed', { licenseRevoked: cfg.onReversal === 'revoke' });
  return { status: 'processed' };
}

/** Recuperação/reinstalação: reemite para uma NOVA instalação do mesmo apoiador, revogando a anterior (transferência legítima). */
export function transferLicense(store: Store, cfg: CentralConfig, licenseId: string, supporterId: string, newInstallationId: string): string {
  const cur = store.licenses.get(licenseId);
  const req = [...store.requests.values()].find((r) => r.licenseId === licenseId);
  if (!cur || !req || req.supporterId !== supporterId) throw new Error('Licença não pertence a este apoiador.');
  if (cur.status !== 'active') throw new Error('Licença revogada não pode ser transferida.');
  if (!/^inst_[0-9a-f-]{36}$/.test(newInstallationId)) throw new Error('installationId inválido');
  cur.status = 'revoked';
  const payload: LicensePayload = { ...cur.payload, licenseId: `lic_${crypto.randomUUID()}`, installationId: newInstallationId, issuedAt: nowIso(cfg) };
  const token = signLicense(payload, cfg.privateKey);
  store.licenses.set(payload.licenseId, { token, payload, status: 'active' });
  req.licenseId = payload.licenseId;
  store.audit.push({ at: payload.issuedAt, type: 'license.transferred', ref: req.id, detail: { from: licenseId, to: payload.licenseId } });
  return token;
}
