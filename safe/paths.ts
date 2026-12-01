import { SafeError } from './errors.ts';
import type { Limits } from './limits.ts';

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const DRIVE = /^[A-Za-z]:/;

/**
 * Valida e normaliza o nome de uma entrada de arquivo compactado.
 * Retorna segmentos POSIX relativos. Qualquer ambiguidade é rejeitada (nunca "corrigida").
 */
export function validateEntryPath(raw: string, limits: Pick<Limits, 'maxDepth' | 'maxPathLength' | 'maxSegmentLength'>): { segments: string[]; isDir: boolean } {
  if (raw.length === 0) throw new SafeError('PATH_INVALID', 'Caminho vazio');
  if (raw.includes('\u0000')) throw new SafeError('PATH_INVALID', 'Caminho com byte nulo');
  if (CONTROL.test(raw)) throw new SafeError('PATH_INVALID', 'Caminho com caracteres de controle');
  if (raw.includes('\\')) throw new SafeError('PATH_INVALID', 'Caminho com barra invertida');
  if (raw.startsWith('/')) throw new SafeError('PATH_ABSOLUTE', 'Caminho absoluto');
  if (DRIVE.test(raw)) throw new SafeError('PATH_ABSOLUTE', 'Caminho com letra de unidade');
  if (raw.length > limits.maxPathLength) throw new SafeError('PATH_TOO_LONG', 'Caminho excede o limite');

  const isDir = raw.endsWith('/');
  const segments = (isDir ? raw.slice(0, -1) : raw).split('/');
  for (const s of segments) {
    if (s === '') throw new SafeError('PATH_INVALID', 'Segmento de caminho vazio');
    if (s === '..') throw new SafeError('PATH_TRAVERSAL', 'Path traversal (..)');
    if (s === '.') throw new SafeError('PATH_INVALID', 'Segmento "." não permitido');
    if (Buffer.byteLength(s) > limits.maxSegmentLength) throw new SafeError('PATH_TOO_LONG', 'Segmento excede o limite');
  }
  if (segments.length > limits.maxDepth) throw new SafeError('PATH_TOO_DEEP', 'Profundidade excede o limite');
  return { segments, isDir };
}

/** Chave de colisão: duas entradas com a mesma chave colidiriam em sistemas case-insensitive/normalizados. */
export function collisionKey(segments: string[]): string {
  return segments.join('/').normalize('NFKC').toLowerCase();
}

export type SensitiveKind = 'env' | 'key';

/** Arquivos que NUNCA são gravados no snapshot. `env` tem só os nomes extraídos; `key` é apenas registrado. */
export function classifySensitive(segments: string[]): SensitiveKind | null {
  const name = segments[segments.length - 1].toLowerCase();
  if (name === '.env' || name.startsWith('.env.') || name.endsWith('.env')) return 'env';
  if (/\.(pem|key|p12|pfx|jks|keystore|ppk)$/.test(name)) return 'key';
  if (/^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/.test(name) && !name.endsWith('.pub')) return 'key';
  if (name === '.npmrc' || name === '.netrc' || name === '.pgpass' || name === 'credentials.json' || name === 'service-account.json') return 'key';
  return null;
}

/** Diretórios que não são extraídos (nem descompactados): conteúdo gerado/externo ou metadados de VCS. */
export function skipReason(segments: string[]): string | null {
  if (segments.includes('.git')) return 'vcs';
  if (segments.includes('node_modules')) return 'node_modules';
  return null;
}

/** Extrai apenas os NOMES das variáveis de um .env. Os valores são descartados aqui. */
export function parseEnvNames(buf: Buffer): { names: string[]; withValue: string[] } {
  const names: string[] = [];
  const withValue: string[] = [];
  for (const line of buf.toString('utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!m) continue;
    names.push(m[1]);
    const v = m[2].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (v.length > 0) withValue.push(m[1]);
  }
  return { names: [...new Set(names)], withValue: [...new Set(withValue)] };
}
