import type { EnvRef, Finding, SensitiveInput } from './types.ts';
import { lineOf } from './classify.ts';

const CODE_PATTERNS: { re: RegExp; source: EnvRef['sources'][number] }[] = [
  { re: /import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g, source: 'vite' },
  { re: /import\.meta\.env\[\s*['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]\s*\]/g, source: 'vite' },
  { re: /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g, source: 'node' },
  { re: /process\.env\[\s*['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]\s*\]/g, source: 'node' },
  { re: /Deno\.env\.get\(\s*['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]/g, source: 'deno' },
];
const BUILTIN = new Set(['MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL', 'NODE_ENV']);
const CLIENT_PREFIX = /^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_|NUXT_PUBLIC_|EXPO_PUBLIC_)/;
const SECRETISH = /(SERVICE_ROLE|SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN|API_KEY|_KEY$|CREDENTIAL|DATABASE_URL|DB_URL|WEBHOOK)/i;
/** Nomes públicos por design, mesmo contendo "KEY" (ex.: chave anon/publishable do Supabase). */
const PUBLIC_BY_DESIGN = /(ANON_KEY|PUBLISHABLE|PUBLIC_KEY|_URL$|PROJECT_ID|PROJECT_REF|SITE_KEY)/i;
const EXAMPLE_FILE = /\.(example|sample|template|dist|defaults?)$/i;

function classifyName(name: string): EnvRef['classification'] {
  const client = CLIENT_PREFIX.test(name);
  const secret = SECRETISH.test(name) && !PUBLIC_BY_DESIGN.test(name);
  // Com prefixo público, só padrões fortes indicam erro; "*_API_KEY" de navegador (mapas, captcha) é público por design.
  if (client) return /(SERVICE_ROLE|SECRET|PRIVATE|PASSWORD|PASSWD)/i.test(name) ? 'secret_exposed' : 'public_client';
  return secret || /SERVICE_ROLE/i.test(name) ? 'server_secret' : 'server_config';
}

/** Coleta NOMES de variáveis (dotenv e código). Valores nunca são lidos aqui. */
export function collectEnv(texts: Map<string, string>, sensitive: SensitiveInput[]): { refs: EnvRef[]; findings: Finding[] } {
  const map = new Map<string, EnvRef>();
  const get = (name: string): EnvRef => {
    let r = map.get(name);
    if (!r) {
      r = { name, sources: [], locations: [], definedInDotenv: false, dotenvHasValue: false, clientExposed: CLIENT_PREFIX.test(name), supabaseRelated: /SUPABASE/i.test(name), classification: classifyName(name), exampleOnly: true };
      map.set(name, r);
    }
    return r;
  };
  const findings: Finding[] = [];

  for (const s of sensitive) {
    if (s.kind === 'key') {
      findings.push({ code: 'secret.key_file', detector: 'env', severity: 'high', category: 'secret', title: 'Arquivo de chave/credencial presente no projeto (não importado)', file: s.path, recommendation: 'Considere o conteúdo comprometido; rotacione e remova do repositório.' });
      continue;
    }
    const withValue = new Set(s.withValue ?? []);
    const example = EXAMPLE_FILE.test(s.path);
    for (const n of s.names ?? []) {
      const r = get(n);
      if (!r.sources.includes('dotenv')) r.sources.push('dotenv');
      if (!example) { r.definedInDotenv = true; r.dotenvHasValue ||= withValue.has(n); r.exampleOnly = false; }
      r.locations.push({ file: s.path });
    }
    if (example) {
      findings.push({ code: 'env.example_file', detector: 'env', severity: 'info', category: 'secret', credentialClass: 'example', title: 'Arquivo de exemplo de variáveis (somente nomes registrados)', file: s.path,
        detail: `${s.names?.length ?? 0} variável(is) documentada(s). Arquivos de exemplo não deveriam conter valores reais; o conteúdo não foi importado.` });
      continue;
    }
    const secretish = [...withValue].filter((n) => classifyName(n) === 'server_secret' || classifyName(n) === 'secret_exposed');
    findings.push({
      credentialClass: secretish.length > 0 ? 'private_secret' : 'env_reference',
      code: 'env.dotenv_committed', detector: 'env', severity: secretish.length > 0 ? 'high' : 'medium', category: 'secret',
      title: 'Arquivo .env presente no projeto (valores não importados)', file: s.path,
      detail: `${s.names?.length ?? 0} variável(is) declarada(s); ${withValue.size} com valor preenchido. Apenas os nomes foram registrados.`,
      recommendation: 'Rotacione as chaves que tenham valor real e mantenha .env fora do versionamento.',
    });
  }

  for (const [file, text] of texts) {
    for (const { re, source } of CODE_PATTERNS) {
      for (const m of text.matchAll(re)) {
        if (BUILTIN.has(m[1])) continue;
        const r = get(m[1]);
        r.exampleOnly = false;
        if (!r.sources.includes(source)) r.sources.push(source);
        if (r.locations.length < 20) r.locations.push({ file, line: lineOf(text, m.index!) });
      }
    }
  }

  for (const r of map.values()) {
    if (r.classification === 'secret_exposed') {
      findings.push({ code: 'env.secret_exposed_to_client', detector: 'env', severity: 'high', category: 'secret', credentialClass: 'private_secret', file: r.locations[0]?.file, line: r.locations[0]?.line, title: `Variável "${r.name}" será exposta ao navegador pelo prefixo público`, detail: 'Variáveis com prefixo VITE_/NEXT_PUBLIC_ são embutidas no bundle do cliente.', recommendation: 'Mover para o backend e rotacionar.' });
    }
  }
  return { refs: [...map.values()].sort((a, b) => a.name.localeCompare(b.name)), findings };
}
