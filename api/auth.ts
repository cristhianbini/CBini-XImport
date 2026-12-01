/**
 * Autenticação.
 *  - Modo local (padrão): servidor só em loopback, acessado via túnel SSH do operador → principal administrador local.
 *  - Cloudflare Access (XIMPORT_CF_ACCESS_ENABLED=1): JWT em `Cf-Access-Jwt-Assertion`, validado com `jose`.
 *
 * Segurança (corrigido na 0.3.0 — ver docs/audit.md):
 *  - FALHA FECHADA: com Access ativo, requisição sem JWT válido não recebe principal (antes recebia admin local).
 *  - Emissor e JWKS vêm SOMENTE da configuração (team domain). Antes o emissor era lido de um cabeçalho da
 *    requisição, o que permitiria apontar a validação para um JWKS do atacante.
 * Nada aqui implementa criptografia própria.
 */
import { jwtVerify, createRemoteJWKSet } from 'jose';

export interface Principal {
  email: string;
  role: 'admin' | 'operator' | 'viewer';
  source: 'cf-access' | 'local';
  exp: number;
}

export interface AuthContext {
  enabled: boolean;
  /** AUD tag da aplicação no Cloudflare Access. */
  audience: string;
  /** Team domain, ex.: "minhaempresa" (→ https://minhaempresa.cloudflareaccess.com). */
  team?: string;
  /** E-mails com papel admin / operator (o restante autenticado é viewer). */
  admins?: string[];
  operators?: string[];
}

const ADMIN_EMAIL = (process.env.XIMPORT_ADMIN_EMAIL ?? 'admin@cbini.local').toLowerCase();
const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

function localPrincipal(): Principal {
  return { email: ADMIN_EMAIL, role: 'admin', source: 'local', exp: Date.now() + 12 * 60 * 60 * 1000 };
}

let jwksCache: { url: string; set: ReturnType<typeof createRemoteJWKSet> } | undefined;
function jwksFor(issuer: string) {
  const url = `${issuer}/cdn-cgi/access/certs`;
  if (jwksCache?.url !== url) jwksCache = { url, set: createRemoteJWKSet(new URL(url)) };
  return jwksCache.set;
}

/** Resolve o principal. Nunca lança; devolve null quando a requisição não está autenticada. */
export async function authenticate(req: { headers: Record<string, string | undefined> }, ctx: AuthContext): Promise<Principal | null> {
  if (!ctx.enabled) return localPrincipal();
  const team = (ctx.team ?? process.env.XIMPORT_CF_ACCESS_TEAM ?? '').trim();
  if (!team || !/^[a-z0-9-]{1,63}$/i.test(team) || !ctx.audience) return null; // configuração incompleta: nega tudo
  const token = req.headers['cf-access-jwt-assertion'];
  if (!token) return null;
  const issuer = `https://${team}.cloudflareaccess.com`;
  try {
    const { payload } = await jwtVerify(token, jwksFor(issuer), { issuer, audience: ctx.audience });
    const email = String(payload['email'] ?? '').toLowerCase();
    if (!email) return null;
    const admins = ctx.admins ?? list(process.env.XIMPORT_ADMINS);
    const operators = ctx.operators ?? list(process.env.XIMPORT_OPERATORS);
    const role: Principal['role'] = admins.includes(email) ? 'admin' : operators.includes(email) ? 'operator' : 'viewer';
    const exp = typeof payload['exp'] === 'number' ? payload['exp'] * 1000 : Date.now();
    return { email, role, source: 'cf-access', exp };
  } catch {
    return null;
  }
}

export function requireRole(principal: Principal | null, required: 'admin' | 'operator' | 'viewer'): boolean {
  if (!principal) return false;
  const order = { viewer: 0, operator: 1, admin: 2 };
  return order[principal.role] >= order[required];
}
