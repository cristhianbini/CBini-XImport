import type { ScanFile } from './types.ts';

const LANG: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  sql: 'sql', css: 'css', scss: 'css', html: 'html', json: 'json', toml: 'toml', yaml: 'yaml', yml: 'yaml',
  md: 'markdown', py: 'python', go: 'go', rs: 'rust', sh: 'shell',
};
const ASSET = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'avif', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp4', 'mp3', 'pdf']);
const CODE = new Set(['typescript', 'javascript']);

export function extOf(p: string): string {
  const base = p.slice(p.lastIndexOf('/') + 1);
  const i = base.lastIndexOf('.');
  return i <= 0 ? '' : base.slice(i + 1).toLowerCase();
}

export function classify(p: string): { category: string; language: string | null } {
  const ext = extOf(p);
  const base = p.slice(p.lastIndexOf('/') + 1);
  const language = LANG[ext] ?? null;
  let category = 'other';
  if (/^supabase\/functions\//.test(p)) category = 'edge_function';
  else if (/^supabase\/migrations\/.*\.sql$/i.test(p)) category = 'migration';
  else if (/^supabase\//.test(p)) category = 'supabase_config';
  else if (ext === 'sql') category = 'sql';
  else if (/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/.test(p)) category = 'lockfile';
  else if (/(^|\/)(package\.json|tsconfig[\w.-]*\.json|vite\.config\.\w+|tailwind\.config\.\w+|postcss\.config\.\w+|components\.json|eslint\.config\.\w+|\.eslintrc[\w.]*|Dockerfile|docker-compose\.ya?ml)$/.test(p)) category = 'config';
  else if (ASSET.has(ext)) category = 'asset';
  else if (language && CODE.has(language)) category = /(^|\/)(src|app|pages|components|lib)\//.test(p) || /\.(tsx|jsx)$/.test(p) ? 'frontend' : 'code';
  else if (ext === 'css' || ext === 'scss' || ext === 'html') category = 'frontend';
  else if (ext === 'md') category = 'docs';
  else if (['json', 'toml', 'yaml', 'yml'].includes(ext) || base.startsWith('.')) category = 'config';
  return { category, language };
}

export function isTextCandidate(p: string): boolean {
  const ext = extOf(p);
  return !ASSET.has(ext) && !/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/.test(p) && !/\.min\.(js|css)$/.test(p);
}

export const MAX_TEXT_BYTES = 1024 * 1024;
export const TOTAL_TEXT_BUDGET = 64 * 1024 * 1024;

export async function loadTexts(files: ScanFile[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let budget = TOTAL_TEXT_BUDGET;
  for (const f of files) {
    if (!isTextCandidate(f.path) || f.size > MAX_TEXT_BYTES || f.size > budget) continue;
    const buf = await f.read();
    if (buf.subarray(0, 8192).includes(0)) continue;
    budget -= buf.length;
    out.set(f.path, buf.toString('utf8'));
  }
  return out;
}

export function lineOf(text: string, index: number): number {
  let n = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

/**
 * Caminhos de teste, fixtures, mocks, exemplos e documentação. Evidências encontradas SOMENTE aí não contam como
 * integração real nem como uso em produção (ex.: hosts de fixtures confundidos com serviços externos).
 */
export function isTestPath(p: string): boolean {
  return /(^|\/)(tests?|__tests__|__mocks__|fixtures?|mocks?|e2e|cypress|playwright|stories|storybook|examples?|samples?|docs?)\//i.test(p)
    || /\.(test|spec|stories|e2e)\.[cm]?[jt]sx?$/i.test(p);
}
