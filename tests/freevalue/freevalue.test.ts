/** FreeValue com transações SINTÉTICAS (provedor falso, chaves geradas no teste). Nenhum dinheiro, nenhum serviço externo. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signLicense, verifyLicense, newInstallationId, type LicensePayload } from '../../freevalue/license.ts';
import { buildWall, demoContributions, type Contribution } from '../../freevalue/wall.ts';
import { createActivation, handleWebhook, transferLicense, memoryStore, type PaymentProvider, type ProviderEvent, type CentralConfig } from '../../freevalue/central.ts';

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const PUB = { 'test-2026': publicKey.export({ type: 'spki', format: 'pem' }).toString() };
const inst = newInstallationId();
const base = (): LicensePayload => ({ v: 1, kid: 'test-2026', licenseId: 'lic_x', product: 'cbini-ximport', installationId: inst, kind: 'freevalue', issuedAt: '2026-11-30T00:00:00Z', expiresAt: null, displayName: null, issuer: 'teste' });

test('licença: Ed25519 válida; adulteração, outra instalação/produto, chave desconhecida e expiração são recusadas', () => {
  const tok = signLicense(base(), privateKey);
  assert.match(tok, /^CFVL1\.[\w-]+\.[\w-]+$/);
  assert.equal(verifyLicense(tok, PUB, { installationId: inst, product: 'cbini-ximport' }).valid, true);
  const [p, b, s] = tok.split('.');
  const forged = JSON.parse(Buffer.from(b, 'base64url').toString()); forged.installationId = newInstallationId();
  assert.match((verifyLicense(`${p}.${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${s}`, PUB, { installationId: forged.installationId, product: 'cbini-ximport' }) as { reason: string }).reason, /Assinatura/);
  assert.match((verifyLicense(tok, PUB, { installationId: newInstallationId(), product: 'cbini-ximport' }) as { reason: string }).reason, /outra instalação/);
  assert.match((verifyLicense(tok, PUB, { installationId: inst, product: 'outro' }) as { reason: string }).reason, /outro produto/);
  assert.match((verifyLicense(tok, {}, { installationId: inst, product: 'cbini-ximport' }) as { reason: string }).reason, /desconhecida/);
  const exp = signLicense({ ...base(), expiresAt: '2020-01-01T00:00:00Z' }, privateKey);
  assert.match((verifyLicense(exp, PUB, { installationId: inst, product: 'cbini-ximport' }) as { reason: string }).reason, /expirada/);
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  assert.equal(verifyLicense(signLicense(base(), other), PUB, { installationId: inst, product: 'cbini-ximport' }).valid, false, 'chave privada de terceiros');
  assert.ok(!tok.includes('E2E') && !JSON.stringify(base()).match(/amount|stripe|endToEnd/i), 'sem dados financeiros no token');
});

/** Provedor SINTÉTICO: assina eventos com HMAC (como webhooks reais), mínimos configuráveis. */
function syntheticProvider(secret = crypto.randomBytes(32)) {
  let n = 0;
  const p: PaymentProvider & { sign: (e: ProviderEvent) => { body: string; headers: Record<string, string> } } = {
    id: 'sintetico',
    minAmountCents: (m) => (m === 'pix_bank' ? 1 : 50),
    createCharge: async () => ({ providerRef: `syn_charge_${++n}`, checkout: { kind: 'pix', value: 'PIX-SINTETICO-NAO-PAGAVEL' } }),
    verifyEvent: (raw, h) => {
      const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
      if (!h['x-synthetic-signature'] || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(h['x-synthetic-signature'].padEnd(sig.length).slice(0, sig.length)))) throw new Error('assinatura inválida');
      return JSON.parse(raw) as ProviderEvent;
    },
    sign: (e) => { const body = JSON.stringify(e); return { body, headers: { 'x-synthetic-signature': crypto.createHmac('sha256', secret).update(body).digest('hex') } }; },
  };
  return p;
}
const cfg = (over: Partial<CentralConfig> = {}): CentralConfig => ({ product: 'cbini-ximport', issuer: 'licencas.cbini.com.br (teste)', kid: 'test-2026', privateKey, live: false, onReversal: 'revoke', ...over });
const consent = { showName: true, showAmount: true, showDate: true };

test('central: mínimo por meio de pagamento (Pix Stripe ≥ R$ 0,50; Pix bancário permite R$ 0,01)', async () => {
  const s = memoryStore(); const pv = syntheticProvider();
  await assert.rejects(() => createActivation(s, pv, cfg(), { installationId: inst, supporterId: 'sup1', amountCents: 1, method: 'pix_stripe', consent, publicName: 'Ana' }), /mínimo/);
  const ok = await createActivation(s, pv, cfg(), { installationId: inst, supporterId: 'sup1', amountCents: 1, method: 'pix_bank', consent, publicName: 'Ana' });
  assert.match(ok.requestId, /^req_/);
  await assert.rejects(() => createActivation(s, pv, cfg(), { installationId: 'qualquer', supporterId: 's', amountCents: 100, method: 'pix_bank', consent, publicName: null }), /installationId/);
});

test('webhook: autenticidade, idempotência, emissão única, valor/moeda/modo conferidos, licença verificável', async () => {
  const s = memoryStore(); const pv = syntheticProvider(); const c = cfg();
  await createActivation(s, pv, c, { installationId: inst, supporterId: 'sup1', amountCents: 500, method: 'pix_stripe', consent, publicName: 'Ana' });
  const ref = 'syn_charge_1';
  const forged = { body: JSON.stringify({ eventId: 'evX', type: 'payment.succeeded', providerRef: ref, amountCents: 500, currency: 'BRL', live: false }), headers: { 'x-synthetic-signature': 'f'.repeat(64) } };
  assert.throws(() => handleWebhook(s, pv, c, forged.body, forged.headers), /assinatura/);
  const wrongAmount = pv.sign({ eventId: 'ev0', type: 'payment.succeeded', providerRef: ref, amountCents: 499, currency: 'BRL', live: false });
  assert.equal(handleWebhook(s, pv, c, wrongAmount.body, wrongAmount.headers).status, 'ignored');
  const liveEv = pv.sign({ eventId: 'ev0b', type: 'payment.succeeded', providerRef: ref, amountCents: 500, currency: 'BRL', live: true });
  assert.equal(handleWebhook(s, pv, c, liveEv.body, liveEv.headers).reason, 'Modo do evento difere da configuração.');
  const ev = pv.sign({ eventId: 'ev1', type: 'payment.succeeded', providerRef: ref, amountCents: 500, currency: 'brl', live: false });
  const r1 = handleWebhook(s, pv, c, ev.body, ev.headers);
  assert.equal(r1.status, 'processed');
  assert.equal(handleWebhook(s, pv, c, ev.body, ev.headers).status, 'duplicate', 'reentrega do mesmo evento');
  const again = pv.sign({ eventId: 'ev2', type: 'payment.succeeded', providerRef: ref, amountCents: 500, currency: 'BRL', live: false });
  assert.equal(handleWebhook(s, pv, c, again.body, again.headers).licenseToken, r1.licenseToken, 'outro evento do mesmo pagamento não emite segunda licença');
  assert.equal(s.licenses.size, 1);
  assert.equal(verifyLicense(r1.licenseToken!, PUB, { installationId: inst, product: 'cbini-ximport' }).valid, true);
  assert.ok(!r1.licenseToken!.includes(ref), 'referência financeira não vira credencial');
});

test('estorno/contestação: contribuição sai do mural e a licença é revogada (política configurável); transferência legítima', async () => {
  const s = memoryStore(); const pv = syntheticProvider(); const c = cfg();
  await createActivation(s, pv, c, { installationId: inst, supporterId: 'sup1', amountCents: 1000, method: 'card_stripe', consent, publicName: 'Ana' });
  const ok = pv.sign({ eventId: 'e1', type: 'payment.succeeded', providerRef: 'syn_charge_1', amountCents: 1000, currency: 'BRL', live: false });
  const lic = handleWebhook(s, pv, c, ok.body, ok.headers).licenseToken!;
  const licId = [...s.licenses.keys()][0];
  const inst2 = newInstallationId();
  const moved = transferLicense(s, c, licId, 'sup1', inst2);
  assert.equal(s.licenses.get(licId)!.status, 'revoked');
  assert.equal(verifyLicense(moved, PUB, { installationId: inst2, product: 'cbini-ximport' }).valid, true);
  assert.throws(() => transferLicense(s, c, [...s.licenses.keys()][1], 'outro-apoiador', newInstallationId()), /não pertence/);
  assert.equal(buildWall(s.contributions, 'top').length, 1);
  const ref = pv.sign({ eventId: 'e2', type: 'payment.refunded', providerRef: 'syn_charge_1', amountCents: 1000, currency: 'BRL', live: false });
  handleWebhook(s, pv, c, ref.body, ref.headers);
  assert.equal(buildWall(s.contributions, 'top').length, 0, 'estornada não aparece');
  assert.ok([...s.licenses.values()].every((l) => l.status === 'revoked'));
  assert.ok(lic.length > 0);
});

test('mural: acumula por apoiador, respeita anonimato e retirada de autorização, não revela valores ocultos pela posição', () => {
  const mk = (id: string, sup: string, cents: number, d: string, cons: Partial<Contribution['consent']> = {}, name: string | null = sup): Contribution => ({ id, supporterId: sup, product: 'cbini-ximport', amountCents: cents, currency: 'BRL', confirmedAt: `${d}T10:00:00Z`, status: 'confirmed', consent: { showName: true, showAmount: true, showDate: true, ...cons }, publicName: name });
  const list = [mk('1', 'Ana', 100, '2026-10-01'), mk('2', 'Ana', 1, '2026-11-02'), mk('3', 'Bia', 99999, '2026-11-03', { showAmount: false }), mk('4', 'Caio', 50, '2026-11-04', { showName: false }), mk('5', 'Duda', 500, '2026-11-05')];
  const top = buildWall(list, 'top');
  assert.deepEqual(top.map((e) => e.name), ['Duda', 'Ana', 'Apoiador anônimo', 'Bia']);
  assert.equal(top.find((e) => e.name === 'Ana')!.amountCents, 101); assert.equal(top.find((e) => e.name === 'Ana')!.contributions, 2);
  assert.equal(top.find((e) => e.name === 'Bia')!.amountCents, null, 'valor oculto');
  assert.ok(!JSON.stringify(top).includes('Caio'), 'anônimo sem nome');
  const withdrawn = [...list, mk('6', 'Ana', 1, '2026-11-30', { showName: false })];
  assert.ok(!buildWall(withdrawn, 'top').some((e) => e.name === 'Ana'), 'autorização retirada vale para todo o histórico');
  assert.deepEqual(buildWall(list, 'monthly', { month: '2026-10' }).map((e) => e.name), ['Ana']);
  assert.equal(buildWall(list, 'recent')[0].name, 'Duda');
  const demo = buildWall(demoContributions(), 'top');
  assert.ok(demo.length > 0 && demo.every((e) => e.synthetic), 'demonstração sempre marcada');
  assert.equal(buildWall(demoContributions(), 'product', { product: 'outro-produto-cbini' }).length, 1);
});
