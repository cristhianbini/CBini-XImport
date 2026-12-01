/**
 * Cria uma VERSÃO ADAPTADA independente a partir de um snapshot verificado:
 *   snapshot (somente leitura) → cópia temporária → transformações determinísticas → árvore imutável em <adaptedRoot>/<hash>.
 * O original nunca é alterado; a mesma entrada gera o mesmo hash (reprodutível). Nada é executado aqui.
 */
import { lstat, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { createWorkcopy, promoteSnapshot, sha256File, type Manifest, type ManifestFile } from '../safe/index.ts';
import type { ScanResult } from '../scan/types.ts';
import { assessReadiness, type Readiness } from './readiness.ts';
import { removePlatformScripts, removeLovableTagger, publicEnvFile, adaptationReport, type Change } from './transforms.ts';

export interface AdaptInput {
  snapshotDir: string; adaptedRoot: string; tmpRoot: string; scan: ScanResult;
  /** Valores das variáveis PÚBLICAS (vão para o navegador). Segredos nunca entram aqui. */
  publicEnv?: Record<string, string>;
  sourceLabel: string;
}
export type AdaptOutcome =
  | { ok: true; hash: string; dir: string; manifest: Manifest; readiness: Readiness; changes: Change[]; reused: boolean }
  | { ok: false; readiness: Readiness };

const VITE_CONFIGS = ['vite.config.ts', 'vite.config.js', 'vite.config.mts', 'vite.config.mjs'];

async function readIf(file: string): Promise<string | null> {
  try { const st = await lstat(file); return st.isFile() && st.size < 1_000_000 ? await readFile(file, 'utf8') : null; } catch { return null; }
}

async function listFiles(root: string, rel = ''): Promise<ManifestFile[]> {
  const out: ManifestFile[] = [];
  for (const name of (await readdir(path.join(root, rel))).sort()) {
    const r = rel ? `${rel}/${name}` : name;
    const st = await lstat(path.join(root, r));
    if (st.isDirectory()) out.push(...await listFiles(root, r));
    else if (st.isFile()) out.push({ path: r, size: st.size, sha256: await sha256File(path.join(root, r)) });
    else throw new Error(`Entrada não permitida na versão adaptada: ${r}`);
  }
  return out;
}

export async function createAdaptedVersion(input: AdaptInput): Promise<AdaptOutcome> {
  const tree = path.join(input.snapshotDir, 'tree');
  const viteName = (await Promise.all(VITE_CONFIGS.map(async (n) => ((await readIf(path.join(tree, n))) !== null ? n : null)))).find(Boolean) ?? null;
  const readiness = assessReadiness(input.scan, { packageJson: await readIf(path.join(tree, 'package.json')), viteConfig: viteName ? await readIf(path.join(tree, viteName)) : null });
  if (!readiness.supported || !readiness.plan) return { ok: false, readiness };

  const work = path.join(input.tmpRoot, `adapt-${randomBytes(8).toString('hex')}`);
  await createWorkcopy(input.snapshotDir, work);
  try {
    const changes: Change[] = [];
    const html = await readIf(path.join(work, 'index.html'));
    if (html !== null) {
      const r = removePlatformScripts(html);
      if (r.removed) { await writeFile(path.join(work, 'index.html'), r.html); changes.push({ file: 'index.html', action: 'modified', reason: `Removido(s) ${r.removed} script(s) da plataforma de origem (não fazem parte da aplicação; carregariam código de terceiros).` }); }
    }
    if (viteName) {
      const v = await readIf(path.join(work, viteName));
      const r = v === null ? null : removeLovableTagger(v);
      if (r?.changed) { await writeFile(path.join(work, viteName), r.text); changes.push({ file: viteName, action: 'modified', reason: 'Removido o plugin de desenvolvimento lovable-tagger (só existe no editor da plataforma).' }); }
    }
    const env = input.publicEnv ?? {};
    if (Object.keys(env).length) {
      await writeFile(path.join(work, '.env.production'), publicEnvFile(env, readiness.publicEnv));
      changes.push({ file: '.env.production', action: 'added', reason: `Variáveis públicas de build: ${Object.keys(env).sort().join(', ')}.` });
    }
    const missing = readiness.publicEnv.filter((n) => !(n in env));
    const reportChanges = [...changes, { file: 'XIMPORT-ADAPTATION.md', action: 'added' as const, reason: 'Relatório desta adaptação (origem, alterações, plano de execução).' }];
    const plan = readiness.plan;
    await writeFile(path.join(work, 'XIMPORT-ADAPTATION.md'), `${adaptationReport(reportChanges, { source: input.sourceLabel, stack: readiness.stack })}
## Plano de execução (sandbox)
- Imagem: \`${plan.image}\`
- Instalação: \`${plan.install.join(' ')}\`
- Build: \`${plan.build.join(' ')}\`
- Testes: ${plan.test ? `\`${plan.test.join(' ')}\`` : 'não há'}
- Saída: \`${plan.outputDir}/\`
${missing.length ? `\n> Variáveis públicas sem valor informado: ${missing.join(', ')} (o build usará o padrão do projeto, se houver).\n` : ''}`);
    const files = await listFiles(work);
    const snap = await promoteSnapshot(work, input.adaptedRoot, files);
    return { ok: true, hash: snap.id, dir: snap.dir, manifest: snap.manifest, readiness, changes: reportChanges, reused: snap.reused };
  } catch (e) {
    await rm(work, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}
