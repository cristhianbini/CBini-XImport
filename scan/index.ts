import { readdir, lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Finding, ScanFile, ScanResult, SensitiveInput } from './types.ts';
import { SEVERITY_ORDER } from './types.ts';
import { classify, loadTexts } from './classify.ts';
import { analyzeDeps } from './deps.ts';
import { detectStack } from './stack.ts';
import { analyzeSupabase } from './supabase.ts';
import { collectEnv } from './env.ts';
import { scanSecrets } from './secrets.ts';
import { diagnose, RULES_VERSION } from './diagnose.ts';
import { buildPlanDetailed } from './plan.ts';
import { analyzeArchitecture } from './arch.ts';
import { inventoryTech } from './tech.ts';

export * from './types.ts';
export { renderReport } from './report.ts';
export { redactSecrets } from './secrets.ts';
export { RULES_VERSION } from './diagnose.ts';

export interface ScanOptions { sensitive?: SensitiveInput[] }

/** Análise estática completa. Somente lê conteúdo como texto; nunca executa, importa ou avalia código do projeto. */
export async function scanProject(files: ScanFile[], opts: ScanOptions = {}): Promise<ScanResult> {
  const sensitive = opts.sensitive ?? [];
  const texts = await loadTexts(files);

  const inventory = files.map((f) => ({ path: f.path, size: f.size, ...classify(f.path) })).sort((a, b) => (a.path < b.path ? -1 : 1));
  const byCategory: Record<string, number> = {};
  const languageBytes: Record<string, number> = {};
  for (const i of inventory) {
    byCategory[i.category] = (byCategory[i.category] ?? 0) + 1;
    if (i.language) languageBytes[i.language] = (languageBytes[i.language] ?? 0) + i.size;
  }

  const { report: deps, findings: depFindings } = await analyzeDeps(files, texts);
  const stack = detectStack(files, deps, texts);
  const { report: supabase, findings: sbFindings } = analyzeSupabase(files, texts, deps);
  const { refs: env, findings: envFindings } = collectEnv(texts, sensitive);
  const secretFindings = scanSecrets(texts);

  const findings: Finding[] = [...secretFindings, ...envFindings, ...sbFindings, ...depFindings]
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  const architecture = analyzeArchitecture(files, deps, texts);
  const technologies = inventoryTech(files, deps, texts, supabase);
  const diagnostic = diagnose(stack, deps, supabase, findings, architecture);
  const { steps: plan, notes: planNotes } = buildPlanDetailed(diagnostic, supabase, architecture);

  return {
    schemaVersion: 1, rulesVersion: RULES_VERSION, inventory,
    stats: { files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), byCategory, languageBytes },
    stack, architecture, technologies, deps, supabase, env, findings, diagnostic, plan, planNotes,
    skippedSensitive: sensitive.map((s) => ({ path: s.path, kind: s.kind })),
  };
}

export async function scanDirectory(root: string): Promise<ScanFile[]> {
  const out: ScanFile[] = [];
  async function walk(dir: string, rel: string) {
    for (const name of (await readdir(dir)).sort()) {
      const abs = path.join(dir, name);
      const st = await lstat(abs);
      const r = rel ? `${rel}/${name}` : name;
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) await walk(abs, r);
      else if (st.isFile()) out.push({ path: r, size: st.size, read: () => readFile(abs) });
    }
  }
  await walk(root, '');
  return out;
}
