/**
 * scripts/dev.ts — inicia o servidor com auto-reload lendo as variáveis XIMPORT_*.
 * Quando XIMPORT_DEV_DEMO=1, popula o banco com um projeto de demonstração
 * (usando a fixture sintética), para reduzir cliques durante a avaliação visual.
 */
import { buildApp } from '../api/server.ts';
import { loadConfig } from '../api/config.ts';
import { importZip } from '../jobs/pipeline.ts';
import { buildZip, type TestEntry } from '../tests/helpers/zipbuilder.ts';
import path from 'node:path';
import { statfs } from 'node:fs/promises';

const FIXTURE_ROOT = path.resolve(import.meta.dirname, '..', 'tests', 'fixtures', 'lovable-app');

interface Dic { name: string; data: string | Buffer }
async function fixtureEntries(rel = ''): Promise<Dic[]> {
  const { readdir } = await import('node:fs/promises');
  const readFile = (await import('node:fs/promises')).readFile;
  const lstat = (await import('node:fs/promises')).lstat;
  const out: Dic[] = [];
  for (const n of (await readdir(path.join(FIXTURE_ROOT, rel))).sort()) {
    const r = rel ? `${rel}/${n}` : n; const abs = path.join(FIXTURE_ROOT, r);
    if ((await lstat(abs)).isDirectory()) out.push(...(await fixtureEntries(r)));
    else out.push({ name: r, data: await readFile(abs) });
  }
  return out;
}

async function demoSetup(config: ReturnType<typeof loadConfig>): Promise<string | null> {
  if (process.env.XIMPORT_DEV_DEMO !== '1') return null;
  const dir = path.join(config.uploadsDir, 'demo');
  await import('node:fs/promises').then((fs) => fs.mkdir(dir, { recursive: true }));
  const entries = await fixtureEntries();
  const zipEntries: TestEntry[] = entries.map((e) => ({ name: `demo-app/${e.name}`, data: e.data }));
  const zipPath = path.join(dir, 'demo.zip');
  await import('node:fs/promises').then((fs) => fs.writeFile(zipPath, buildZip(zipEntries)));
  return zipPath;
}

async function run(): Promise<void> {
  const config = loadConfig();
  const net = process.env.XIMPORT_NET_OFFLINE === '1'
    ? {
        resolve: async (h: string) => [{ address: '127.0.0.1', family: 4 }],
        request: (): never => { throw new Error('Rede desativada (XIMPORT_NET_OFFLINE=1)'); },
      }
    : undefined;

  const { app, db, close } = await buildApp(config, { net });
  const root = await import('node:fs/promises');
  const dataOk = await statfs(config.dataDir).then(() => true).catch(() => false);
  await root.mkdir(config.dataDir, { recursive: true, mode: 0o700 });

  if (dataOk && process.env.XIMPORT_DEV_DEMO === '1') {
    const zip = await demoSetup(config);
    if (zip) {
      try {
        await importZip({ db, dataDir: config.dataDir, actor: 'bootstrap', limits: config.importLimits, net, storageReserveBytes: 0 }, { zipPath: zip, name: 'Demo Lovable (sintético)', originalName: 'demo.zip' });
      } catch (e) { process.stderr.write(`setup demo failed: ${(e as Error).message}\n`); }
    }
  }

  await app.listen({ host: config.host, port: config.port });
  process.stdout.write(`CBini XImport 0.2.0 ouvindo em http://${config.host}:${config.port}\n`);

  if (process.env.XIMPORT_DEV_DEMO === '1') {
    process.stdout.write(`Mode demo ativo: incluo um projeto 'Demo Lovable (sintético)' para inspeção visual sem precisar de importações remotas.\n`);
  }

  const done = async (s: string): Promise<void> => { await close(); process.exit(0); void s; };
  process.on('SIGINT', () => { void done('SIGINT'); });
  process.on('SIGTERM', () => { void done('SIGTERM'); });
}

void run();
