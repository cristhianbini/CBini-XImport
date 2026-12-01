// Servidor estático da aplicação implantada pelo CBini XImport. Roda DENTRO do contêiner (Node puro, sem dependências).
// Serve SITE_DIR (montado somente leitura), fallback de SPA para index.html, cabeçalhos de segurança e
// /__ximport/health com o hash do artefato — o executor confirma que é exatamente o artefato verificado que está no ar.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, realpath } from 'node:fs/promises';
import path from 'node:path';

const SITE = await realpath(process.env.SITE_DIR || '/site');
const PORT = Number(process.env.PORT || 8080);
const ARTIFACT = process.env.XIMPORT_ARTIFACT || null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json', '.wasm': 'application/wasm' };
const HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'" };

async function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p.includes('\0')) return null;
  const abs = path.resolve(SITE, `.${path.posix.normalize(`/${p}`)}`);
  if (abs !== SITE && !abs.startsWith(`${SITE}/`)) return null;
  for (const candidate of [abs, path.join(abs, 'index.html')]) {
    try { const real = await realpath(candidate); if (!real.startsWith(`${SITE}/`)) continue; const st = await stat(real); if (st.isFile()) return { file: real, size: st.size }; } catch { /* próximo */ }
  }
  return null;
}

createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS).end(); return; }
  if (req.url === '/__ximport/health') { res.writeHead(200, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ ok: true, artifact: ARTIFACT })); return; }
  let hit = await resolveFile(req.url || '/');
  const looksLikeAsset = /\.[a-z0-9]{1,8}$/i.test((req.url || '').split('?')[0]);
  if (!hit && !looksLikeAsset) hit = await resolveFile('/index.html'); // fallback de SPA (rotas do cliente)
  if (!hit) { res.writeHead(404, { ...HEADERS, 'content-type': 'text/plain; charset=utf-8' }).end('Não encontrado'); return; }
  const type = TYPES[path.extname(hit.file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { ...HEADERS, 'content-type': type, 'content-length': hit.size, 'cache-control': type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600' });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(hit.file).pipe(res);
}).listen(PORT, '0.0.0.0', () => process.stdout.write(`static-server: ${SITE} em :${PORT} (artefato ${ARTIFACT})\n`));
