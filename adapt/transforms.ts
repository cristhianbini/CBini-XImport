/**
 * Transformações DETERMINÍSTICAS da versão adaptada (o snapshot original nunca é alterado).
 * Cada alteração é registrada com arquivo e motivo — base do relatório "o que foi modificado".
 */
export interface Change { file: string; action: 'modified' | 'added' | 'removed'; reason: string }

const PLATFORM_SCRIPT = /[ \t]*<script\b[^>]*\bsrc=["'][^"']*(?:cdn\.gpteng\.co|gptengineer\.js|lovable\.(?:dev|app))[^"']*["'][^>]*>\s*<\/script>[ \t]*\n?/gi; // só o fim da PRÓPRIA linha: preserva a indentação da seguinte

/** Remove scripts da plataforma de origem (ex.: gptengineer.js da Lovable) que não pertencem à aplicação. */
export function removePlatformScripts(html: string): { html: string; removed: number } {
  let removed = 0;
  const out = html.replace(PLATFORM_SCRIPT, () => { removed++; return ''; });
  return { html: out, removed };
}

/** Remove o plugin de desenvolvimento lovable-tagger do vite.config SOMENTE nos formatos conhecidos; senão, não mexe. */
export function removeLovableTagger(vite: string): { text: string; changed: boolean } {
  let t = vite.replace(/^\s*import\s*\{\s*componentTagger\s*\}\s*from\s*["']lovable-tagger["'];?\s*\n/m, '');
  t = t.replace(/,?\s*mode\s*===\s*["']development["']\s*&&\s*componentTagger\(\)\s*,?/g, (m) => (m.trim().startsWith(',') && m.trim().endsWith(',') ? ',' : ''));
  const changed = t !== vite && !/componentTagger/.test(t);
  return { text: changed ? t : vite, changed };
}

const ENV_NAME = /^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_)[A-Z0-9_]{1,80}$/;
/** .env.production apenas com variáveis PÚBLICAS (vão para o navegador por definição). */
export function publicEnvFile(values: Record<string, string>, allowed: string[]): string {
  const lines = ['# Gerado pelo CBini XImport: SOMENTE variáveis públicas (incorporadas ao bundle do navegador).'];
  for (const [k, v] of Object.entries(values).sort()) {
    if (!allowed.includes(k) || !ENV_NAME.test(k)) throw new Error(`Variável não permitida: ${k}`);
    if (/[\r\n]/.test(v) || v.length > 2000) throw new Error(`Valor inválido para ${k}`);
    lines.push(`${k}=${JSON.stringify(v)}`);
  }
  return `${lines.join('\n')}\n`;
}

export function adaptationReport(changes: Change[], meta: { source: string; stack: string }): string {
  return [`# Adaptação CBini XImport`, '', `- Origem: ${meta.source}`, `- Stack: ${meta.stack}`, '', '| Arquivo | Ação | Motivo |', '|---|---|---|',
    ...changes.map((c) => `| \`${c.file}\` | ${c.action} | ${c.reason} |`), ''].join('\n');
}
