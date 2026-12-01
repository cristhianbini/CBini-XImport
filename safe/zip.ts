import { open, mkdir, lstat, rm, readdir, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { constants as fsc } from 'node:fs';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { SafeError } from './errors.ts';
import { resolveLimits } from './limits.ts';
import type { Limits } from './limits.ts';
import { classifySensitive, collisionKey, parseEnvNames, skipReason, validateEntryPath } from './paths.ts';
import type { SensitiveKind } from './paths.ts';

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOC = 0x07064b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;
const MAX_CD_BYTES = 32 * 1024 * 1024;
const CHUNK = 64 * 1024;

interface ZipEntry {
  rawName: Buffer;
  name: string;
  method: number;
  crc: number;
  compSize: number;
  size: number;
  offset: number;
  kind: 'file' | 'dir';
}

export interface ExtractedFile { path: string; size: number; sha256: string }
export interface SensitiveFile { path: string; kind: SensitiveKind; names?: string[]; withValue?: string[] }
export interface ExtractResult {
  files: ExtractedFile[];
  skipped: { path: string; reason: string }[];
  sensitive: SensitiveFile[];
  totalBytes: number;
  strippedRoot: string | null;
}
export interface ExtractOptions {
  limits?: Partial<Limits>;
  signal?: AbortSignal;
  stripRoot?: boolean;
}

const corrupt = (msg: string) => new SafeError('ARCHIVE_CORRUPT', msg);

async function readAt(fh: FileHandle, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const { bytesRead } = await fh.read(buf, done, length - done, position + done);
    if (bytesRead === 0) throw corrupt('Arquivo compactado truncado');
    done += bytesRead;
  }
  return buf;
}

async function readCentralDirectory(fh: FileHandle, fileSize: number, limits: Limits): Promise<ZipEntry[]> {
  if (fileSize > limits.maxArchiveBytes) throw new SafeError('LIMIT_ARCHIVE_SIZE', 'Arquivo compactado excede o limite');
  if (fileSize < 22) throw corrupt('Arquivo não é um ZIP válido');

  const tailLen = Math.min(fileSize, 22 + 0xffff);
  const tailStart = fileSize - tailLen;
  const tail = await readAt(fh, tailStart, tailLen);
  const candidates: number[] = [];
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === SIG_EOCD && i + 22 + tail.readUInt16LE(i + 20) === tail.length) candidates.push(i);
  }
  if (candidates.length === 0) throw corrupt('Fim do diretório central não encontrado');
  if (candidates.length > 1) throw corrupt('Fim do diretório central ambíguo');
  const e = candidates[0];
  const eocdAbs = tailStart + e;

  if (e >= 20 && tail.readUInt32LE(e - 20) === SIG_ZIP64_LOC) throw new SafeError('ARCHIVE_UNSUPPORTED', 'ZIP64 não suportado');
  const disk = tail.readUInt16LE(e + 4);
  const cdDisk = tail.readUInt16LE(e + 6);
  const entriesDisk = tail.readUInt16LE(e + 8);
  const total = tail.readUInt16LE(e + 10);
  const cdSize = tail.readUInt32LE(e + 12);
  const cdOffset = tail.readUInt32LE(e + 16);
  if (disk !== 0 || cdDisk !== 0 || entriesDisk !== total) throw new SafeError('ARCHIVE_UNSUPPORTED', 'ZIP em múltiplos discos');
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new SafeError('ARCHIVE_UNSUPPORTED', 'ZIP64 não suportado');
  if (total > limits.maxEntries) throw new SafeError('LIMIT_ENTRIES', 'Quantidade de entradas excede o limite');
  if (cdSize > MAX_CD_BYTES || cdOffset + cdSize > eocdAbs) throw corrupt('Diretório central inconsistente');

  const cd = await readAt(fh, cdOffset, cdSize);
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < total; i++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CEN) throw corrupt('Entrada do diretório central inválida');
    const host = cd.readUInt16LE(p + 4) >> 8;
    const flags = cd.readUInt16LE(p + 8);
    const method = cd.readUInt16LE(p + 10);
    const crc = cd.readUInt32LE(p + 16);
    const compSize = cd.readUInt32LE(p + 20);
    const size = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const diskStart = cd.readUInt16LE(p + 34);
    const extAttr = cd.readUInt32LE(p + 38);
    const offset = cd.readUInt32LE(p + 42);
    const next = p + 46 + nameLen + extraLen + commentLen;
    if (next > cd.length) throw corrupt('Entrada do diretório central truncada');
    if (nameLen > limits.maxPathLength * 4) throw new SafeError('PATH_TOO_LONG', 'Nome de entrada excede o limite');
    if (compSize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new SafeError('ARCHIVE_UNSUPPORTED', 'ZIP64 não suportado');
    if (diskStart !== 0) throw new SafeError('ARCHIVE_UNSUPPORTED', 'ZIP em múltiplos discos');
    if (flags & 0x1 || flags & 0x40) throw new SafeError('ARCHIVE_ENCRYPTED', 'Entrada criptografada');
    if (flags & 0x2000) throw new SafeError('ARCHIVE_UNSUPPORTED', 'Diretório central mascarado');
    if (method !== 0 && method !== 8) throw new SafeError('ARCHIVE_UNSUPPORTED', `Método de compressão ${method} não suportado`);

    const rawName = cd.subarray(p + 46, p + 46 + nameLen);
    let name: string;
    try { name = new TextDecoder('utf-8', { fatal: true }).decode(rawName); } catch { throw new SafeError('PATH_INVALID', 'Nome de entrada não é UTF-8 válido'); }

    let kind: 'file' | 'dir' = name.endsWith('/') ? 'dir' : 'file';
    if (host === 3) {
      const fmt = (extAttr >>> 16) & 0o170000;
      if (fmt === 0o120000) throw new SafeError('ENTRY_SYMLINK', 'Link simbólico rejeitado');
      if (fmt !== 0 && fmt !== 0o100000 && fmt !== 0o040000) throw new SafeError('ENTRY_SPECIAL', 'Arquivo especial rejeitado');
      if ((fmt === 0o040000) !== (kind === 'dir') && fmt !== 0) throw corrupt('Tipo da entrada inconsistente');
    } else if ((extAttr & 0x10) !== 0 && kind === 'file') {
      throw corrupt('Tipo da entrada inconsistente');
    }
    if (kind === 'dir' && (size !== 0 || compSize > 2)) throw corrupt('Diretório com conteúdo');
    entries.push({ rawName: Buffer.from(rawName), name, method, crc, compSize, size, offset, kind });
    p = next;
  }
  if (p !== cd.length) throw corrupt('Diretório central com bytes excedentes');

  // Entradas sobrepostas (zip bombs "quine"): o próximo cabeçalho não pode começar dentro dos dados do anterior.
  const sorted = [...entries].sort((a, b) => a.offset - b.offset);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const minEnd = a.offset + 30 + a.rawName.length + a.compSize;
    if (minEnd > cdOffset) throw corrupt('Dados da entrada ultrapassam o diretório central');
    if (i + 1 < sorted.length && sorted[i + 1].offset < minEnd) throw new SafeError('ARCHIVE_OVERLAP', 'Entradas sobrepostas');
  }
  return entries;
}

interface Plan {
  entry: ZipEntry;
  segments: string[];
  action: 'file' | 'dir' | 'skip' | 'sensitive';
  reason?: string;
  sensitive?: SensitiveKind;
}

function planEntries(entries: ZipEntry[], limits: Limits, stripRoot: boolean): { plans: Plan[]; strippedRoot: string | null } {
  const parsed = entries.map((entry) => ({ entry, ...validateEntryPath(entry.name, limits) }));

  let root: string | null = null;
  if (stripRoot && parsed.length > 0) {
    const first = parsed[0].segments[0];
    const same = parsed.every((x) => x.segments[0] === first && (x.segments.length > 1 || x.isDir));
    if (same && parsed.some((x) => x.segments.length > 1)) root = first;
  }

  const seen = new Set<string>();
  const plans: Plan[] = [];
  for (const x of parsed) {
    const segments = root ? x.segments.slice(1) : x.segments;
    if (segments.length === 0) continue;
    const key = collisionKey(segments);
    if (seen.has(key)) throw new SafeError('ENTRY_DUPLICATE', 'Entradas duplicadas (ou colisão de maiúsculas/normalização)');
    seen.add(key);
    if (x.isDir) { plans.push({ entry: x.entry, segments, action: 'dir' }); continue; }
    const skip = skipReason(segments);
    if (skip) { plans.push({ entry: x.entry, segments, action: 'skip', reason: skip }); continue; }
    const sens = classifySensitive(segments);
    if (sens) { plans.push({ entry: x.entry, segments, action: 'sensitive', sensitive: sens }); continue; }
    plans.push({ entry: x.entry, segments, action: 'file' });
  }
  return { plans, strippedRoot: root };
}

function mapStreamError(err: unknown, signal: AbortSignal): SafeError {
  if (err instanceof SafeError) return err;
  if (signal.aborted || (err as { name?: string })?.name === 'AbortError') return new SafeError('LIMIT_TIME', 'Tempo de processamento excedido');
  return corrupt('Dados compactados inválidos');
}

/**
 * Extrai um ZIP com validação completa ANTES de gravar e limites aplicados sobre os bytes REAIS
 * durante a descompressão (os tamanhos declarados no arquivo não são confiados).
 * `destRoot` deve ser um diretório novo/vazio; em qualquer falha ele é removido.
 */
export async function extractZip(zipPath: string, destRoot: string, options: ExtractOptions = {}): Promise<ExtractResult> {
  const limits = resolveLimits(options.limits);
  const signal = AbortSignal.any([AbortSignal.timeout(limits.timeoutMs), ...(options.signal ? [options.signal] : [])]);
  const root = path.resolve(destRoot);
  let fh: FileHandle | undefined;
  try {
    const st = await stat(zipPath);
    if (!st.isFile()) throw corrupt('Origem não é um arquivo regular');
    await mkdir(root, { recursive: true, mode: 0o700 });
    if ((await readdir(root)).length > 0) throw new SafeError('DEST_NOT_EMPTY', 'Diretório de destino não está vazio');

    fh = await open(zipPath, 'r');
    const entries = await readCentralDirectory(fh, st.size, limits);
    const { plans, strippedRoot } = planEntries(entries, limits, options.stripRoot ?? true);

    let declared = 0;
    for (const pl of plans) {
      if (pl.action !== 'file') continue;
      if (pl.entry.size > limits.maxFileBytes) throw new SafeError('LIMIT_FILE_SIZE', 'Arquivo excede o limite individual');
      declared += pl.entry.size;
    }
    if (declared > limits.maxTotalBytes) throw new SafeError('LIMIT_TOTAL_SIZE', 'Tamanho total excede o limite');

    const result: ExtractResult = { files: [], skipped: [], sensitive: [], totalBytes: 0, strippedRoot };
    const madeDirs = new Set<string>();

    const ensureDir = async (segs: string[]) => {
      for (let i = 1; i <= segs.length; i++) {
        const rel = segs.slice(0, i).join('/');
        if (madeDirs.has(rel)) continue;
        const abs = path.join(root, rel);
        if (path.relative(root, abs).startsWith('..')) throw new SafeError('PATH_TRAVERSAL', 'Destino fora da raiz');
        try { await mkdir(abs, { mode: 0o755 }); } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw new SafeError('ENTRY_CONFLICT', 'Não foi possível criar diretório');
          const l = await lstat(abs);
          if (!l.isDirectory()) throw new SafeError('ENTRY_CONFLICT', 'Conflito entre arquivo e diretório');
        }
        madeDirs.add(rel);
      }
    };

    for (const pl of plans) {
      if (signal.aborted) throw new SafeError('LIMIT_TIME', 'Tempo de processamento excedido');
      const rel = pl.segments.join('/');
      if (pl.action === 'dir') { await ensureDir(pl.segments); continue; }
      if (pl.action === 'skip') { result.skipped.push({ path: rel, reason: pl.reason! }); continue; }
      if (pl.action === 'sensitive' && pl.sensitive === 'key') {
        result.skipped.push({ path: rel, reason: 'sensitive:key' });
        result.sensitive.push({ path: rel, kind: 'key' });
        continue;
      }

      const e = pl.entry;
      const local = await readAt(fh, e.offset, 30);
      if (local.readUInt32LE(0) !== SIG_LOC) throw corrupt('Cabeçalho local inválido');
      const lName = local.readUInt16LE(26);
      const lExtra = local.readUInt16LE(28);
      if (local.readUInt16LE(8) !== e.method) throw corrupt('Método divergente entre cabeçalhos');
      const lNameBuf = await readAt(fh, e.offset + 30, lName);
      if (!lNameBuf.equals(e.rawName)) throw corrupt('Nome divergente entre cabeçalhos');
      const dataStart = e.offset + 30 + lName + lExtra;
      if (dataStart + e.compSize > st.size) throw corrupt('Dados da entrada truncados');

      let compIn = 0;
      let outBytes = 0;
      let crc = 0;
      const hash = crypto.createHash('sha256');
      const sensChunks: Buffer[] = [];
      const archiveFh = fh;

      async function* source() {
        let pos = dataStart;
        let left = e.compSize;
        while (left > 0) {
          const n = Math.min(CHUNK, left);
          const buf = await readAt(archiveFh, pos, n);
          pos += n; left -= n; compIn += n;
          yield buf;
        }
      }

      const meter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          outBytes += chunk.length;
          const total = result.totalBytes + outBytes;
          if (outBytes > limits.maxFileBytes) return cb(new SafeError('LIMIT_FILE_SIZE', 'Arquivo excede o limite individual'));
          if (total > limits.maxTotalBytes) return cb(new SafeError('LIMIT_TOTAL_SIZE', 'Tamanho total excede o limite'));
          if (outBytes > limits.ratioMinBytes && outBytes / Math.max(compIn, 1) > limits.maxRatio) return cb(new SafeError('LIMIT_RATIO', 'Razão de compressão suspeita'));
          if (total > limits.ratioMinBytes && total / st.size > limits.maxRatio) return cb(new SafeError('LIMIT_RATIO', 'Razão de compressão total suspeita'));
          if (outBytes > e.size) return cb(corrupt('Tamanho real diverge do declarado'));
          if (pl.action === 'sensitive' && outBytes > limits.maxSensitiveBytes) return cb(new SafeError('LIMIT_FILE_SIZE', 'Arquivo sensível excede o limite'));
          crc = zlib.crc32(chunk, crc);
          hash.update(chunk);
          cb(null, chunk);
        },
      });

      let sink: Writable;
      let outFh: FileHandle | undefined;
      if (pl.action === 'sensitive') {
        sink = new Writable({ write(chunk: Buffer, _e, cb) { sensChunks.push(chunk); cb(); } });
      } else {
        await ensureDir(pl.segments.slice(0, -1));
        const abs = path.join(root, rel);
        if (path.relative(root, abs).startsWith('..')) throw new SafeError('PATH_TRAVERSAL', 'Destino fora da raiz');
        try {
          outFh = await open(abs, fsc.O_WRONLY | fsc.O_CREAT | fsc.O_EXCL | fsc.O_NOFOLLOW, 0o644);
        } catch { throw new SafeError('ENTRY_CONFLICT', 'Não foi possível criar o arquivo (já existe ou conflito)'); }
        sink = outFh.createWriteStream({ autoClose: true });
      }

      try {
        const stages: (Readable | Transform | Writable)[] = [Readable.from(source(), { objectMode: false }) as Readable];
        if (e.method === 8) stages.push(zlib.createInflateRaw({ chunkSize: 16 * 1024 }));
        stages.push(meter, sink);
        await pipeline(stages as [Readable, ...Transform[], Writable], { signal });
      } catch (err) {
        throw mapStreamError(err, signal);
      }

      if (outBytes !== e.size) throw corrupt('Tamanho real diverge do declarado');
      if ((crc >>> 0) !== e.crc) throw corrupt('CRC32 não confere');
      result.totalBytes += outBytes;

      if (pl.action === 'sensitive') {
        const { names, withValue } = parseEnvNames(Buffer.concat(sensChunks));
        result.skipped.push({ path: rel, reason: 'sensitive:env' });
        result.sensitive.push({ path: rel, kind: 'env', names, withValue });
      } else {
        result.files.push({ path: rel, size: outBytes, sha256: hash.digest('hex') });
      }
    }
    result.files.sort((a, b) => (a.path < b.path ? -1 : 1));
    return result;
  } catch (err) {
    await fh?.close().catch(() => {});
    fh = undefined;
    await rm(root, { recursive: true, force: true }).catch(() => {});
    if (err instanceof SafeError) throw err;
    throw mapStreamError(err, signal);
  } finally {
    await fh?.close().catch(() => {});
  }
}
