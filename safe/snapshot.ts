import { chmod, lstat, mkdir, readFile, readdir, rename, rm, writeFile, copyFile } from 'node:fs/promises';
import { constants as fsc } from 'node:fs';
import path from 'node:path';
import { SafeError } from './errors.ts';
import { sha256, sha256File } from './hash.ts';

export interface ManifestFile { path: string; size: number; sha256: string }
export interface Manifest { version: 1; id: string; files: ManifestFile[]; totalBytes: number }

export function buildManifest(files: ManifestFile[]): Manifest {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
  const id = sha256(sorted.map((f) => `${f.path}\0${f.size}\0${f.sha256}\n`).join(''));
  return { version: 1, id, files: sorted, totalBytes: sorted.reduce((n, f) => n + f.size, 0) };
}

async function* walk(dir: string, rel = ''): AsyncGenerator<{ rel: string; abs: string; dir: boolean }> {
  for (const name of (await readdir(dir)).sort()) {
    const abs = path.join(dir, name);
    const r = rel ? `${rel}/${name}` : name;
    const st = await lstat(abs);
    if (st.isDirectory()) { yield { rel: r, abs, dir: true }; yield* walk(abs, r); } else yield { rel: r, abs, dir: false };
  }
}

async function makeReadOnly(root: string) {
  const dirs: string[] = [];
  for await (const e of walk(root)) { if (e.dir) dirs.push(e.abs); else await chmod(e.abs, 0o444); }
  for (const d of dirs.reverse()) await chmod(d, 0o555);
  await chmod(root, 0o555);
}

async function makeWritable(root: string) {
  await chmod(root, 0o755).catch(() => {});
  for await (const e of walk(root)) await chmod(e.abs, e.dir ? 0o755 : 0o644).catch(() => {});
}

/**
 * Promove o diretório temporário (já extraído e validado) a snapshot imutável e endereçado por conteúdo:
 *   <snapshotsDir>/<id>/tree/        arquivos (somente leitura)
 *   <snapshotsDir>/<id>/manifest.json
 * Se o mesmo conteúdo já existir, reutiliza o snapshot e descarta o temporário.
 */
export async function promoteSnapshot(tmpDir: string, snapshotsDir: string, files: ManifestFile[]): Promise<{ id: string; dir: string; manifest: Manifest; reused: boolean }> {
  const manifest = buildManifest(files);
  const dir = path.join(snapshotsDir, manifest.id);
  await mkdir(snapshotsDir, { recursive: true, mode: 0o700 });
  try {
    await lstat(dir);
    await makeWritable(tmpDir);
    await rm(tmpDir, { recursive: true, force: true });
    return { id: manifest.id, dir, manifest, reused: true };
  } catch { /* não existe: segue */ }

  await mkdir(dir, { mode: 0o700 });
  await rename(tmpDir, path.join(dir, 'tree'));
  await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest), { mode: 0o444, flag: 'wx' });
  await makeReadOnly(path.join(dir, 'tree'));
  await chmod(dir, 0o555);
  return { id: manifest.id, dir, manifest, reused: false };
}

/** Confere o snapshot contra o manifesto: conteúdo, conjunto de arquivos, tipos, links e id. */
export async function verifySnapshot(dir: string): Promise<Manifest> {
  const bad = (m: string) => new SafeError('SNAPSHOT_TAMPERED', m);
  let manifest: Manifest;
  try { manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')); } catch { throw bad('Manifesto ausente ou ilegível'); }
  if (buildManifest(manifest.files).id !== manifest.id || path.basename(dir) !== manifest.id) throw bad('Manifesto inconsistente com o id');

  const expected = new Map(manifest.files.map((f) => [f.path, f]));
  const tree = path.join(dir, 'tree');
  for await (const e of walk(tree)) {
    if (e.dir) continue;
    const st = await lstat(e.abs);
    if (st.isSymbolicLink()) throw new SafeError('ENTRY_SYMLINK', `Link simbólico no snapshot: ${e.rel}`);
    if (!st.isFile()) throw new SafeError('ENTRY_SPECIAL', `Arquivo especial no snapshot: ${e.rel}`);
    if (st.nlink > 1) throw new SafeError('ENTRY_HARDLINK', `Hardlink no snapshot: ${e.rel}`);
    const f = expected.get(e.rel);
    if (!f) throw bad(`Arquivo inesperado: ${e.rel}`);
    if (st.size !== f.size || (await sha256File(e.abs)) !== f.sha256) throw bad(`Conteúdo alterado: ${e.rel}`);
    expected.delete(e.rel);
  }
  if (expected.size > 0) throw bad(`Arquivos ausentes: ${expected.size}`);
  return manifest;
}

/** Cria a cópia de trabalho (editável) a partir de um snapshot verificado. O snapshot nunca é modificado. */
export async function createWorkcopy(snapshotDir: string, workDir: string): Promise<void> {
  await verifySnapshot(snapshotDir);
  try { await lstat(workDir); throw new SafeError('DEST_NOT_EMPTY', 'Cópia de trabalho já existe'); } catch (e) { if (e instanceof SafeError) throw e; }
  const tree = path.join(snapshotDir, 'tree');
  await mkdir(workDir, { recursive: true, mode: 0o755 });
  for await (const e of walk(tree)) {
    const target = path.join(workDir, e.rel);
    if (e.dir) await mkdir(target, { mode: 0o755 });
    else await copyFile(e.abs, target, fsc.COPYFILE_EXCL);
  }
  await makeWritable(workDir);
}

export async function removeSnapshot(dir: string): Promise<void> {
  await makeWritable(dir);
  await rm(dir, { recursive: true, force: true });
}
