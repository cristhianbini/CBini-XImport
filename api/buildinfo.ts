/**
 * Identificação do build em execução: versão + commit. Resolve o problema "qual código está realmente no ar?".
 * Ordem: (1) VERSION_COMMIT preenchido por `git archive` (export-subst, ver .gitattributes) — pacotes de instalação;
 * (2) leitura direta de .git (desenvolvimento), só sistema de arquivos, sem executar git; (3) desconhecido.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

export interface BuildInfo { commit: string | null; committedAt: string | null; source: 'archive' | 'git' | 'unknown' }

export function readBuildInfo(root: string): BuildInfo {
  try {
    const raw = readFileSync(path.join(root, 'VERSION_COMMIT'), 'utf8').trim();
    const m = /^([0-9a-f]{40}) (\S+)$/.exec(raw);
    if (m) return { commit: m[1], committedAt: m[2], source: 'archive' };
  } catch { /* sem arquivo */ }
  try {
    const gitDir = path.join(root, '.git');
    if (!existsSync(gitDir)) return { commit: null, committedAt: null, source: 'unknown' };
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    if (/^[0-9a-f]{40}$/.test(head)) return { commit: head, committedAt: null, source: 'git' };
    const ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1];
    if (!ref || ref.includes('..')) return { commit: null, committedAt: null, source: 'unknown' };
    const loose = path.join(gitDir, ref);
    if (existsSync(loose)) return { commit: readFileSync(loose, 'utf8').trim(), committedAt: null, source: 'git' };
    const packed = readFileSync(path.join(gitDir, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`));
    return packed ? { commit: packed.split(' ')[0], committedAt: null, source: 'git' } : { commit: null, committedAt: null, source: 'unknown' };
  } catch { return { commit: null, committedAt: null, source: 'unknown' }; }
}
