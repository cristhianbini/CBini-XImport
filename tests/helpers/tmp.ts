import { mkdtemp, rm, chmod, readdir, lstat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const BASE = '/tmp/opencode';

export async function makeTmp(prefix = 'ximport-test-'): Promise<string> {
  mkdirSync(BASE, { recursive: true });
  return mkdtemp(path.join(BASE, prefix));
}

async function unlock(dir: string) {
  await chmod(dir, 0o755).catch(() => {});
  for (const n of await readdir(dir).catch(() => [] as string[])) {
    const p = path.join(dir, n);
    const st = await lstat(p).catch(() => null);
    if (st?.isDirectory()) await unlock(p);
  }
}

export async function cleanTmp(dir: string) {
  await unlock(dir);
  await rm(dir, { recursive: true, force: true });
}
