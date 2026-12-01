/**
 * CBini FreeValue — formato e verificação de licenças (CFVL). Somente node:crypto.
 * SUSPENSO (0.6.1): o XImport é Apache-2.0; nada no produto depende deste código (docs/freevalue.md).
 *
 * Token: "CFVL1.<payload base64url>.<assinatura Ed25519 base64url>" — assinatura sobre "CFVL1.<payload>".
 * Por que Ed25519: assinaturas pequenas (64 B), verificação rápida, sem parâmetros frágeis (nonce) e suporte nativo no Node.
 * A chave PRIVADA existe somente na central (licencas.cbini.com.br); a instalação conhece apenas chaves PÚBLICAS (por kid).
 *
 * Limite honesto: com código-fonte acessível, qualquer verificação local pode ser removida por quem modifica o software.
 * A licença comprova a contribuição e a origem — não é um mecanismo de proteção inviolável.
 * Identificadores financeiros (EndToEndId, ids da Stripe) NUNCA vão no token: são referências de conciliação só na central.
 */
import crypto from 'node:crypto';

export const LICENSE_PREFIX = 'CFVL1';

export interface LicensePayload {
  v: 1;
  /** Identificador da chave de assinatura (rotação de chaves). */
  kid: string;
  licenseId: string;
  product: string;
  installationId: string;
  /** FreeValue: o acesso é igual para qualquer valor — não existe "nível" de licença. */
  kind: 'freevalue';
  issuedAt: string;
  /** null = sem expiração (duração ainda depende de formalização jurídica). */
  expiresAt: string | null;
  /** Nome público só se o apoiador autorizou; caso contrário null. Nenhum valor monetário no token. */
  displayName: string | null;
  issuer: string;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** Usado SOMENTE pela central (e pelos testes com chaves sintéticas). */
export function signLicense(payload: LicensePayload, privateKey: crypto.KeyObject): string {
  const body = `${LICENSE_PREFIX}.${b64(JSON.stringify(payload))}`;
  return `${body}.${b64(crypto.sign(null, Buffer.from(body), privateKey))}`;
}

export type VerifyResult = { valid: true; payload: LicensePayload } | { valid: false; reason: string };

export function verifyLicense(token: string, publicKeys: Record<string, string>, expect: { installationId: string; product: string; now?: Date }): VerifyResult {
  const t = token.trim();
  if (t.length > 4096) return { valid: false, reason: 'Token grande demais.' };
  const parts = t.split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX) return { valid: false, reason: 'Formato de licença inválido.' };
  let payload: LicensePayload;
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as LicensePayload; } catch { return { valid: false, reason: 'Conteúdo da licença ilegível.' }; }
  const pem = publicKeys[payload.kid];
  if (!pem) return { valid: false, reason: `Chave de verificação "${String(payload.kid).slice(0, 40)}" desconhecida por esta versão.` };
  let ok = false;
  try { ok = crypto.verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey(pem), Buffer.from(parts[2], 'base64url')); } catch { ok = false; }
  if (!ok) return { valid: false, reason: 'Assinatura inválida.' };
  if (payload.v !== 1 || payload.kind !== 'freevalue') return { valid: false, reason: 'Versão ou tipo de licença não suportados.' };
  if (payload.product !== expect.product) return { valid: false, reason: 'Licença de outro produto.' };
  if (payload.installationId !== expect.installationId) return { valid: false, reason: 'Licença emitida para outra instalação.' };
  if (payload.expiresAt && Date.parse(payload.expiresAt) < (expect.now ?? new Date()).getTime()) return { valid: false, reason: 'Licença expirada.' };
  return { valid: true, payload };
}

/** Identificador da instalação: aleatório, sem impressão digital de hardware nem dados do operador (minimização). */
export function newInstallationId(): string {
  return `inst_${crypto.randomUUID()}`;
}
