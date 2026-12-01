/**
 * Prontidão para virar "candidato executável" — stack de referência: aplicação web ESTÁTICA construída com npm
 * (ex.: SPA Vite/React exportada da Lovable SEM backend gerenciado). Fora disso o resultado é bloqueado com motivo:
 * preferimos um fluxo comprovável a prometer suporte universal.
 * Somente leitura de texto (package.json, index.html, vite.config) — nada é executado.
 */
import type { ScanResult } from '../scan/types.ts';

export type CheckStatus = 'ok' | 'warn' | 'block';
export interface Check { id: string; label: string; status: CheckStatus; detail: string }
export interface RunPlan { install: string[]; build: string[]; test: string[] | null; outputDir: string; image: string }
export interface Readiness { stack: 'static-web' | 'unsupported'; supported: boolean; checks: Check[]; plan: RunPlan | null; publicEnv: string[]; integrations: string[] }

export const BUILD_IMAGE = 'docker.io/library/node:24-bookworm-slim';

export function assessReadiness(scan: Pick<ScanResult, 'deps' | 'supabase' | 'architecture' | 'env' | 'findings' | 'stack'>, files: { packageJson: string | null; viteConfig: string | null }): Readiness {
  const checks: Check[] = [];
  const add = (id: string, label: string, status: CheckStatus, detail: string) => checks.push({ id, label, status, detail });
  let pkg: { scripts?: Record<string, string>; engines?: Record<string, string> } | null = null;
  try { pkg = files.packageJson ? JSON.parse(files.packageJson) : null; } catch { pkg = null; }

  add('manifest', 'package.json na raiz', pkg ? 'ok' : 'block', pkg ? 'Encontrado.' : 'Ausente ou inválido: sem manifesto não há build reprodutível.');
  const npmLock = scan.deps.lockfiles.includes('package-lock.json');
  add('lockfile', 'Lockfile npm (package-lock.json)', npmLock ? 'ok' : 'block', npmLock ? 'Instalação reprodutível com npm ci.' : `Necessário para "npm ci" no sandbox${scan.deps.lockfiles.length ? ` (encontrado: ${scan.deps.lockfiles.join(', ')}; gere o package-lock.json)` : ''}.`);
  const build = pkg?.scripts?.build;
  add('build', 'Script de build', build ? 'ok' : 'block', build ? `npm run build → ${build}` : 'package.json sem "scripts.build".');
  const test = pkg?.scripts?.test && !/no test specified/.test(pkg.scripts.test) ? pkg.scripts.test : null;
  add('tests', 'Testes automatizados', test ? 'ok' : 'warn', test ? `npm test → ${test}` : 'Sem script de teste: a homologação dependerá do preview e da verificação do health check.');
  add('backend', 'Sem backend gerenciado (Supabase)', scan.supabase.detected ? 'block' : 'ok', scan.supabase.detected ? 'Usa Supabase: fora da stack de referência (exige migração de banco/autenticação — próxima etapa).' : 'Nenhum backend gerenciado detectado.');
  const r = scan.architecture?.rendering ?? 'unknown';
  const staticOk = r === 'spa' || r === 'ssg' || r === 'static';
  add('runtime', 'Saída estática (SPA/SSG)', staticOk ? 'ok' : 'block', staticOk ? `Classificação: ${r}.` : `Classificação "${r}": exige processo de servidor — fora da stack de referência.`);
  const edge = scan.architecture?.detections.some((d) => ['supabase-edge', 'cf-workers', 'api-server', 'netlify-fn'].includes(d.id));
  add('functions', 'Sem funções de servidor', edge ? 'block' : 'ok', edge ? 'Há funções/servidor (Edge Functions, Workers ou API).' : 'Nenhuma função de servidor.');
  const exposed = scan.env.filter((e) => e.classification === 'secret_exposed').map((e) => e.name);
  add('secrets', 'Nenhum segredo exposto ao navegador', exposed.length ? 'block' : 'ok', exposed.length ? `Variáveis sensíveis com prefixo público: ${exposed.join(', ')} — mova para um backend antes.` : 'OK.');
  const critical = scan.findings.filter((f) => f.category === 'secret' && f.severity === 'critical').length;
  add('credentials', 'Credenciais críticas rotacionadas', critical ? 'block' : 'ok', critical ? `${critical} credencial(is) crítica(s) no código: rotacione e remova antes de construir.` : 'Nenhuma credencial crítica detectada (verificação heurística).');
  add('registry', 'Dependências do registro npm', scan.deps.nonRegistryDeps.length ? 'block' : 'ok', scan.deps.nonRegistryDeps.length ? `Fora do registro: ${scan.deps.nonRegistryDeps.map((d) => d.name).join(', ')}.` : 'Todas do registro npm.');
  add('lifecycle', 'Scripts de instalação', scan.deps.installScripts.length || scan.deps.lockInstallScriptPackages ? 'warn' : 'ok',
    scan.deps.installScripts.length || scan.deps.lockInstallScriptPackages ? `Instalação roda com --ignore-scripts (${scan.deps.lockInstallScriptPackages} pacote(s) com script): se o build depender deles, falhará de forma visível.` : 'Nenhum script de instalação.');
  const integrations = (scan.architecture?.detections ?? []).filter((d) => d.kind === 'integration').map((d) => d.label);
  add('integrations', 'Integrações externas', integrations.length ? 'warn' : 'ok', integrations.length ? `${integrations.join(', ')}: o preview bloqueia chamadas externas (CSP connect-src 'self').` : 'Nenhuma.');
  const publicEnv = scan.env.filter((e) => e.classification === 'public_client' && !e.exampleOnly).map((e) => e.name);
  add('env', 'Variáveis públicas de build', publicEnv.length ? 'warn' : 'ok', publicEnv.length ? `Informe valores para: ${publicEnv.join(', ')} (gravadas em .env.production da versão adaptada).` : 'Nenhuma.');

  const outDir = /outDir\s*:\s*['"`]([\w./-]+)['"`]/.exec(files.viteConfig ?? '')?.[1] ?? 'dist';
  const supported = !checks.some((c) => c.status === 'block');
  const isVite = scan.stack.buildTool === 'vite';
  return {
    stack: supported ? 'static-web' : 'unsupported', supported, checks, publicEnv, integrations,
    plan: build ? { install: ['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], build: ['npm', 'run', 'build', ...(isVite ? ['--', '--base=./'] : [])], test: test ? ['npm', 'test'] : null, outputDir: outDir.replace(/^\.\//, ''), image: BUILD_IMAGE } : null,
  };
}
