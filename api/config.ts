import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveLimits } from '../safe/limits.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface Config {
  host: string;
  port: number;
  dataDir: string;
  dbFile: string;
  snapshotsDir: string;
  uploadsDir: string;
  appDir: string;
  maxUploadBytes: number;
  maxConcurrentImports: number;
  bodyLimit: number;
  importLimits: ReturnType<typeof resolveLimits>;
  storageReserveBytes: number;
  cfAccess: { enabled: boolean; audience: string; team: string };
  /** local = admin implícito (SÓ em loopback, desenvolvimento) · password = contas locais · cf-access = Cloudflare Access. */
  authMode: 'local' | 'password' | 'cf-access';
  /** Cookie de sessão com atributo Secure (ative quando o painel for servido por HTTPS). */
  cookieSecure: boolean;
  sessionMaxAgeMs: number;
}

const num = (s: string | undefined, d: number): number => {
  const v = Number(s);
  return Number.isFinite(v) && v > 0 ? v : d;
};
const bool = (s: string | undefined, d: boolean): boolean => s === undefined ? d : /^(1|y|t|true|sim)$/i.test(s);

/**
 * Configuração do servidor. Tudo configurável por variável de ambiente; "loopback only" é o padrão.
 * Cold-start seguro (CORS/CSP/headers de segurança aplicados externamente a esta etapa).
 */
export function loadConfig(over: Partial<Config> = {}): Config {
  const importLimits = resolveLimits({
    maxArchiveBytes: num(process.env.IMPORT_MAX_ARCHIVE_BYTES, 100 * 1024 * 1024),
    maxTotalBytes: num(process.env.IMPORT_MAX_TOTAL_BYTES, 500 * 1024 * 1024),
    maxEntries: num(process.env.IMPORT_MAX_ENTRIES, 20_000),
    maxFileBytes: num(process.env.IMPORT_MAX_FILE_BYTES, 25 * 1024 * 1024),
    maxRatio: num(process.env.IMPORT_MAX_RATIO, 100),
    maxDepth: num(process.env.IMPORT_MAX_DEPTH, 20),
    maxPathLength: num(process.env.IMPORT_MAX_PATH_LENGTH, 255),
    timeoutMs: num(process.env.IMPORT_TIMEOUT_MS, 120_000),
  });
  return {
    host: process.env.XIMPORT_HOST ?? over.host ?? '127.0.0.1',
    port: num(process.env.XIMPORT_PORT ?? process.env.PORT, over.port ?? 8787),
    dataDir: process.env.XIMPORT_DATA_DIR ?? over.dataDir ?? path.join(root, 'data'),
    dbFile: process.env.XIMPORT_DB_FILE ?? over.dbFile ?? path.join(root, 'data', 'ximport.db'),
    snapshotsDir: process.env.XIMPORT_SNAPSHOTS_DIR ?? over.snapshotsDir ?? path.join(root, 'data', 'snapshots'),
    uploadsDir: process.env.XIMPORT_UPLOADS_DIR ?? over.uploadsDir ?? path.join(root, 'data', 'uploads'),
    appDir: process.env.XIMPORT_APP_DIR ?? over.appDir ?? path.join(root, 'app', 'dist'),
    maxUploadBytes: num(process.env.XIMPORT_MAX_UPLOAD_BYTES, 110 * 1024 * 1024),
    maxConcurrentImports: num(process.env.XIMPORT_MAX_CONCURRENT, 1),
    bodyLimit: num(process.env.XIMPORT_BODY_LIMIT, 2 * 1024 * 1024),
    storageReserveBytes: num(process.env.XIMPORT_STORAGE_RESERVE_BYTES, 512 * 1024 * 1024),
    importLimits,
    cfAccess: {
      enabled: bool(process.env.XIMPORT_CF_ACCESS_ENABLED, false),
      audience: process.env.XIMPORT_CF_ACCESS_AUDIENCE ?? '',
      team: process.env.XIMPORT_CF_ACCESS_TEAM ?? '',
    },
    sessionMaxAgeMs: num(process.env.XIMPORT_SESSION_MAX_AGE_MS, 12 * 60 * 60 * 1000),
    authMode: ((): Config['authMode'] => {
      const m = process.env.XIMPORT_AUTH;
      if (m === 'local' || m === 'password' || m === 'cf-access') return m;
      return bool(process.env.XIMPORT_CF_ACCESS_ENABLED, false) ? 'cf-access' : 'local';
    })(),
    cookieSecure: bool(process.env.XIMPORT_COOKIE_SECURE, false),
    ...over,
  };
}

export type { Config as ServerConfig };
