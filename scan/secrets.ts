import type { CredentialClass, Finding } from './types.ts';
import { lineOf } from './classify.ts';

interface Rule { type: string; re: RegExp; severity: Finding['severity']; title: string; recommendation: string; cls: CredentialClass }

const ROTATE = 'Revogue/rotacione a credencial no provedor de origem e remova-a do código-fonte. Considere-a comprometida.';

// Os padrões são usados para DETECTAR e REDIGIR. O texto casado nunca é armazenado em achados.
export const RULES: Rule[] = [
  { type: 'private_key', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?-----/g, severity: 'critical', title: 'Chave privada no código-fonte', recommendation: ROTATE , cls: 'private_secret' },
  { type: 'supabase_secret_key', re: /\bsb_secret_[A-Za-z0-9_-]{16,}/g, severity: 'critical', title: 'Chave secreta do Supabase no código-fonte', recommendation: ROTATE , cls: 'admin_token' },
  { type: 'supabase_pat', re: /\bsbp_[0-9a-f]{40}\b/g, severity: 'critical', title: 'Token de acesso pessoal do Supabase no código-fonte', recommendation: ROTATE , cls: 'admin_token' },
  { type: 'github_token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g, severity: 'critical', title: 'Token do GitHub no código-fonte', recommendation: ROTATE , cls: 'private_secret' },
  { type: 'aws_access_key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, severity: 'critical', title: 'Chave de acesso AWS no código-fonte', recommendation: ROTATE , cls: 'private_secret' },
  { type: 'stripe_live_key', re: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}/g, severity: 'critical', title: 'Chave live do Stripe no código-fonte', recommendation: ROTATE , cls: 'private_secret' },
  { type: 'llm_api_key', re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}/g, severity: 'high', title: 'Possível chave de API de IA no código-fonte', recommendation: ROTATE , cls: 'private_secret' },
  { type: 'db_url_with_password', re: /\bpostgres(?:ql)?:\/\/[^\s:@/'"]{1,64}:[^\s@/'"]{3,128}@[^\s'"]{3,200}/g, severity: 'critical', title: 'URL de conexão PostgreSQL com senha embutida', recommendation: ROTATE , cls: 'admin_token' },
  { type: 'generic_secret', re: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["'](?![^"']*(?:your|example|placeholder|changeme|xxx|<|\$\{|process\.env|import\.meta))[^"'\s]{12,}["']/gi, severity: 'medium', title: 'Possível credencial atribuída em texto claro', recommendation: 'Mova para variável de ambiente e rotacione se for real.' , cls: 'unknown' },
];

/** Chaves publicáveis por design: registradas como informação, nunca como segredo. */
const PUBLIC_RULES: { type: string; re: RegExp; title: string }[] = [
  { type: 'stripe_publishable', re: /\bpk_(?:live|test)_[A-Za-z0-9]{16,}/g, title: 'Chave publicável do Stripe (pública por design)' },
  { type: 'supabase_publishable', re: /\bsb_publishable_[A-Za-z0-9_-]{16,}/g, title: 'Chave publicável do Supabase (pública por design)' },
];

/** Valores que são claramente exemplos/placeholders (o texto em si nunca é armazenado). */
const PLACEHOLDER = /x{6,}|0{8,}|example|exemplo|dummy|sample|placeholder|changeme|your[_-]?|<[^>]*>|\*{4,}/i;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

function jwtRole(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.role === 'string' ? payload.role : null;
  } catch { return null; }
}

export function scanSecrets(texts: Map<string, string>): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  const push = (f: Finding) => { const k = `${f.code}|${f.file}|${f.line}`; if (!seen.has(k)) { seen.add(k); out.push(f); } };

  for (const [file, text] of texts) {
    for (const m of text.matchAll(JWT_RE)) {
      const role = jwtRole(m[0]);
      const line = lineOf(text, m.index!);
      if (role === 'service_role') push({ code: 'secret.supabase_service_role', detector: 'secrets', severity: 'critical', category: 'secret', credentialClass: 'admin_token', title: 'Chave service_role do Supabase no código-fonte', file, line, detail: 'JWT com papel service_role ignora RLS e concede acesso total ao banco.', recommendation: ROTATE });
      else if (role === 'anon' || role === 'authenticated') push({ code: 'secret.supabase_anon_key', detector: 'secrets', severity: 'info', category: 'secret', credentialClass: 'public_key', title: 'Chave anon do Supabase embutida (pública por design)', file, line, detail: 'Não é segredo, mas depende de RLS correto. Será descartada na migração para infraestrutura própria.' });
      else push({ code: 'secret.jwt', detector: 'secrets', severity: 'low', category: 'secret', credentialClass: 'unknown', title: 'JWT embutido no código-fonte', file, line, recommendation: 'Verifique se o token ainda é válido e remova-o.' });
    }
    for (const r of RULES) {
      r.re.lastIndex = 0;
      for (const m of text.matchAll(r.re)) {
        const line = lineOf(text, m.index!);
        // Em URLs de conexão só a senha decide (o host pode ser legitimamente "example").
        const secretPart = r.type === 'db_url_with_password' ? (/:\/\/[^:]+:([^@]+)@/.exec(m[0])?.[1] ?? m[0]) : m[0];
        if (PLACEHOLDER.test(secretPart)) {
          push({ code: `secret.${r.type}.example`, detector: 'secrets', severity: 'info', category: 'secret', credentialClass: 'example', title: `${r.title} — aparenta ser exemplo/placeholder`, file, line, detail: 'Classificado como exemplo pelo formato do valor. Confirme manualmente.' });
          continue;
        }
        push({ code: `secret.${r.type}`, detector: 'secrets', severity: r.severity, category: 'secret', credentialClass: r.cls, title: r.title, file, line, recommendation: r.recommendation });
      }
    }
    for (const r of PUBLIC_RULES) {
      for (const m of text.matchAll(r.re)) push({ code: `secret.${r.type}`, detector: 'secrets', severity: 'info', category: 'secret', credentialClass: 'public_key', title: r.title, file, line: lineOf(text, m.index!) });
    }
  }
  return out;
}

/** Substitui qualquer segredo reconhecível por [REDACTED:tipo]. Use em mensagens de erro e logs. */
export function redactSecrets(input: string): string {
  let s = input.replace(JWT_RE, '[REDACTED:jwt]');
  for (const r of RULES) s = s.replace(new RegExp(r.re.source, r.re.flags), `[REDACTED:${r.type}]`);
  return s;
}
