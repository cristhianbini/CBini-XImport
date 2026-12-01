import zlib from 'node:zlib';

export interface TestEntry {
  name: string;
  data?: Buffer | string;
  method?: 'store' | 'deflate';
  mode?: number;          // permissões unix (inclui tipo, ex.: 0o120000 | 0o777)
  host?: number;          // 3 = unix (padrão), 0 = dos
  flags?: number;
  declaredSize?: number;  // mente sobre o tamanho descompactado
  crc?: number;           // força CRC
  raw?: Buffer;           // dados já compactados (substitui `data`)
  offsetOverride?: number;
  localName?: string;     // nome diferente no cabeçalho local
}

export interface BuildOptions { comment?: string; extraTail?: Buffer }

export function buildZip(entries: TestEntry[], opts: BuildOptions = {}): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const isDir = e.name.endsWith('/');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data ?? '');
    const method = e.method === 'store' || isDir ? 0 : 8;
    const comp = e.raw ?? (method === 0 ? data : zlib.deflateRawSync(data));
    const crc = e.crc ?? zlib.crc32(data);
    const size = e.declaredSize ?? data.length;
    const name = Buffer.from(e.name);
    const lname = Buffer.from(e.localName ?? e.name);
    const flags = e.flags ?? 0x800;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(lname.length, 26);
    const localStart = offset;
    parts.push(lh, lname, comp);
    offset += 30 + lname.length + comp.length;

    const host = e.host ?? 3;
    const mode = e.mode ?? (isDir ? 0o040755 : 0o100644);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE((host << 8) | 20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(host === 3 ? (mode << 16) >>> 0 : (isDir ? 0x10 : 0), 38);
    ch.writeUInt32LE(e.offsetOverride ?? localStart, 42);
    central.push(ch, name);
  }
  const cd = Buffer.concat(central);
  const comment = Buffer.from(opts.comment ?? '');
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...parts, cd, eocd, comment, opts.extraTail ?? Buffer.alloc(0)]);
}
