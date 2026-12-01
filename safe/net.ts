import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import crypto from 'node:crypto';
import { open, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { SafeError } from './errors.ts';

export const GITHUB_HOSTS: readonly string[] = ['github.com', 'codeload.github.com', 'api.github.com'];

/* ---------- Análise estrita da URL do GitHub (somente repositórios públicos) ---------- */

export interface GithubRef { owner: string; repo: string; ref: string | null }

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const REF_RE = /^[A-Za-z0-9._\-/]{1,200}$/;

export function parseGithubUrl(input: string): GithubRef {
  const bad = (m: string) => new SafeError('URL_INVALID', m);
  if (typeof input !== 'string' || input.length > 300 || /[\s\u0000-\u001f]/.test(input)) throw bad('URL inválida');
  // Valida a string ORIGINAL: new URL() normaliza "/../" e decodifica, escondendo tentativas de traversal.
  if (/(^|\/)\.{1,2}(\/|$)/.test(input.replace(/^https:\/\//, '')) || /%(2e|2f|5c|00)/i.test(input) || input.includes('//', 8)) throw bad('Caminho inválido na URL');
  let u: URL;
  try { u = new URL(input); } catch { throw bad('URL inválida'); }
  if (u.protocol !== 'https:') throw new SafeError('URL_NOT_ALLOWED', 'Somente https é permitido');
  if (u.hostname !== 'github.com') throw new SafeError('URL_NOT_ALLOWED', 'Somente github.com é permitido');
  if (u.username || u.password || u.port || u.search || u.hash) throw bad('URL com componentes não permitidos');

  const parts = u.pathname.split('/').filter((s, i) => !(i === 0 && s === ''));
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  if (parts.length < 2) throw bad('Informe github.com/{dono}/{repositório}');
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, '');
  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === '.' || repo === '..') throw bad('Dono ou repositório inválido');

  let ref: string | null = null;
  if (parts.length > 2) {
    if (parts[2] !== 'tree' || parts.length < 4) throw bad('Somente /tree/{ref} é suportado');
    ref = parts.slice(3).join('/');
    if (!REF_RE.test(ref) || ref.split('/').some((s) => s === '' || s === '.' || s === '..') || ref.endsWith('.lock')) throw bad('Ref inválida');
  }
  return { owner, repo, ref };
}

/* ---------- Classificação de endereços IP (anti-SSRF) ---------- */

function parseIp(ip: string): { bytes: number[]; v6: boolean } | null {
  if (net.isIPv4(ip)) return { bytes: ip.split('.').map(Number), v6: false };
  if (!net.isIPv6(ip) || ip.includes('%')) return null;
  let head = ip; let tail = '';
  const dbl = ip.indexOf('::');
  if (dbl >= 0) { head = ip.slice(0, dbl); tail = ip.slice(dbl + 2); }
  const toGroups = (s: string): number[] | null => {
    if (s === '') return [];
    const out: number[] = [];
    const items = s.split(':');
    for (let i = 0; i < items.length; i++) {
      if (items[i].includes('.')) {
        if (i !== items.length - 1 || !net.isIPv4(items[i])) return null;
        const b = items[i].split('.').map(Number);
        out.push((b[0] << 8) | b[1], (b[2] << 8) | b[3]);
      } else out.push(parseInt(items[i], 16));
    }
    return out;
  };
  const h = toGroups(head); const t = toGroups(tail);
  if (!h || !t) return null;
  const fill = dbl >= 0 ? 8 - h.length - t.length : 0;
  if (fill < 0 || (dbl < 0 && h.length !== 8)) return null;
  const groups = [...h, ...new Array<number>(fill).fill(0), ...t];
  if (groups.length !== 8) return null;
  return { bytes: groups.flatMap((g) => [g >> 8, g & 0xff]), v6: true };
}

function inCidr(bytes: number[], base: string, bits: number): boolean {
  const b = parseIp(base)!.bytes;
  let left = bits;
  for (let i = 0; i < b.length && left > 0; i++, left -= 8) {
    const mask = left >= 8 ? 0xff : (0xff << (8 - left)) & 0xff;
    if ((bytes[i] & mask) !== (b[i] & mask)) return false;
  }
  return true;
}

const V4_BLOCKED: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
// IPv6: somente unicast global (2000::/3) menos faixas de documentação/transição.
const V6_BLOCKED: [string, number][] = [['2001::', 32], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20], ['2001:10::', 28], ['2001:20::', 28]];

/** true somente para endereços de unicast global roteáveis publicamente. Entrada inválida => false. */
export function isPublicIp(ip: string): boolean {
  const p = parseIp(ip);
  if (!p) return false;
  if (!p.v6) return !V4_BLOCKED.some(([b, n]) => inCidr(p.bytes, b, n));
  // IPv4-mapeado: avalia o IPv4 embutido. IPv4-compatível (::/96) e NAT64 não são aceitos.
  if (inCidr(p.bytes, '::ffff:0:0', 96)) return isPublicIp(p.bytes.slice(12).join('.'));
  if (inCidr(p.bytes, '::', 96) || inCidr(p.bytes, '64:ff9b::', 96)) return false;
  if (!inCidr(p.bytes, '2000::', 3)) return false;
  return !V6_BLOCKED.some(([b, n]) => inCidr(p.bytes, b, n));
}

/* ---------- GET seguro com pinagem de IP (anti DNS rebinding) e redirecionamentos controlados ---------- */

export interface HttpRequestArgs {
  url: URL;
  address: string;
  family: 4 | 6;
  headers: Record<string, string>;
  timeoutMs: number;
}
export interface HttpResponse { status: number; headers: Record<string, string | undefined>; body: Readable }
export type RequestFn = (args: HttpRequestArgs) => Promise<HttpResponse>;
export type ResolveFn = (hostname: string) => Promise<{ address: string; family: number }[]>;

export const defaultResolve: ResolveFn = (h) => dns.lookup(h, { all: true, verbatim: true });

/** Conecta ao IP JÁ validado; o hostname só é usado em SNI/Host. Não há segunda resolução de DNS. */
export const defaultRequest: RequestFn = (args) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: args.address,
        family: args.family,
        port: 443,
        method: 'GET',
        path: args.url.pathname + args.url.search,
        servername: args.url.hostname,
        headers: { ...args.headers, host: args.url.hostname },
        timeout: args.timeoutMs,
        rejectUnauthorized: true,
      },
      (res) => resolve({ status: res.statusCode ?? 0, headers: res.headers as Record<string, string | undefined>, body: res }),
    );
    req.on('timeout', () => req.destroy(new SafeError('NET_TIMEOUT', 'Tempo de rede excedido')));
    req.on('error', (e) => reject(e instanceof SafeError ? e : new SafeError('NET_HTTP', 'Falha de conexão')));
    req.end();
  });

export interface SafeGetOptions {
  resolve?: ResolveFn;
  request?: RequestFn;
  allowedHosts?: readonly string[];
  maxRedirects?: number;
  timeoutMs?: number;
  accept?: string;
}

export async function safeGetStream(rawUrl: string, opts: SafeGetOptions = {}): Promise<{ response: HttpResponse; finalUrl: string }> {
  const resolve = opts.resolve ?? defaultResolve;
  const request = opts.request ?? defaultRequest;
  const allowed = opts.allowedHosts ?? GITHUB_HOSTS;
  const maxRedirects = opts.maxRedirects ?? 3;
  const timeoutMs = opts.timeoutMs ?? 30_000;

  let url = new URL(rawUrl);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (url.protocol !== 'https:') throw new SafeError('NET_REDIRECT', 'Somente https é permitido');
    if (url.username || url.password || url.port) throw new SafeError('URL_NOT_ALLOWED', 'URL com credenciais ou porta não permitida');
    if (!allowed.includes(url.hostname)) throw new SafeError('URL_NOT_ALLOWED', 'Host não autorizado');

    let addrs: { address: string; family: number }[];
    try { addrs = await resolve(url.hostname); } catch { throw new SafeError('NET_DNS', 'Falha ao resolver o host'); }
    if (addrs.length === 0) throw new SafeError('NET_DNS', 'Host sem endereços');
    if (!addrs.every((a) => isPublicIp(a.address))) throw new SafeError('NET_BLOCKED_ADDRESS', 'Host resolve para endereço não público');

    const pick = addrs[0];
    const response = await request({
      url,
      address: pick.address,
      family: pick.family === 6 ? 6 : 4,
      headers: { 'user-agent': 'CBini-XImport/0.1.0', accept: opts.accept ?? '*/*', 'accept-encoding': 'identity' },
      timeoutMs,
    });

    if (response.status >= 300 && response.status < 400) {
      response.body.destroy();
      const loc = response.headers['location'];
      if (!loc) throw new SafeError('NET_REDIRECT', 'Redirecionamento sem destino');
      try { url = new URL(loc, url); } catch { throw new SafeError('NET_REDIRECT', 'Destino de redirecionamento inválido'); }
      continue;
    }
    return { response, finalUrl: url.toString() };
  }
  throw new SafeError('NET_REDIRECT', 'Redirecionamentos em excesso');
}

export interface DownloadResult { bytes: number; sha256: string; finalUrl: string }

/** Baixa para `destPath` (criado com O_EXCL) respeitando limite de bytes real e timeout total. */
export async function downloadToFile(rawUrl: string, destPath: string, maxBytes: number, opts: SafeGetOptions = {}): Promise<DownloadResult> {
  const deadline = AbortSignal.timeout(opts.timeoutMs ?? 120_000);
  const { response, finalUrl } = await safeGetStream(rawUrl, opts);
  if (response.status === 404) { response.body.destroy(); throw new SafeError('NET_HTTP', 'Repositório não encontrado ou não público'); }
  if (response.status !== 200) { response.body.destroy(); throw new SafeError('NET_HTTP', `Resposta HTTP ${response.status}`); }
  const declared = Number(response.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) { response.body.destroy(); throw new SafeError('LIMIT_ARCHIVE_SIZE', 'Download excede o limite'); }

  const fh = await open(destPath, 'wx', 0o600);
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  try {
    for await (const chunk of response.body as AsyncIterable<Buffer>) {
      if (deadline.aborted) throw new SafeError('LIMIT_TIME', 'Tempo de download excedido');
      bytes += chunk.length;
      if (bytes > maxBytes) throw new SafeError('LIMIT_ARCHIVE_SIZE', 'Download excede o limite');
      hash.update(chunk);
      await fh.write(chunk);
    }
  } catch (e) {
    response.body.destroy();
    await fh.close();
    await rm(destPath, { force: true });
    throw e instanceof SafeError ? e : new SafeError('NET_HTTP', 'Falha durante o download');
  }
  await fh.close();
  return { bytes, sha256: hash.digest('hex'), finalUrl };
}

/** Resolve o SHA do commit (best effort) via API pública, sem autenticação. */
export async function resolveCommitSha(g: GithubRef, opts: SafeGetOptions = {}): Promise<string | null> {
  try {
    const ref = g.ref ?? 'HEAD';
    const { response } = await safeGetStream(`https://api.github.com/repos/${g.owner}/${g.repo}/commits/${encodeURI(ref)}`, { ...opts, accept: 'application/vnd.github.sha' });
    if (response.status !== 200) { response.body.destroy(); return null; }
    const chunks: Buffer[] = []; let n = 0;
    for await (const c of response.body as AsyncIterable<Buffer>) { n += c.length; if (n > 1024) { response.body.destroy(); return null; } chunks.push(c); }
    const sha = Buffer.concat(chunks).toString('utf8').trim();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch { return null; }
}

export function githubArchiveUrl(g: GithubRef): string {
  return `https://github.com/${g.owner}/${g.repo}/archive/${g.ref ?? 'HEAD'}.zip`;
}
