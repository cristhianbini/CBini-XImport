// Build sem dependências: copia src/ para dist/, aplica o título público (PUBLIC_APP_TITLE) e grava build.json.
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
if (existsSync('.env.production')) for (const l of readFileSync('.env.production', 'utf8').split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].startsWith('"') ? JSON.parse(m[2]) : m[2];
}
const title = process.env.PUBLIC_APP_TITLE || 'Aplicação de referência';
rmSync('dist', { recursive: true, force: true }); mkdirSync('dist');
writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replaceAll('%APP_TITLE%', title.replace(/[<>&"]/g, '')));
for (const f of ['app.js', 'pricing.js', 'style.css']) copyFileSync(`src/${f}`, `dist/${f}`);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
writeFileSync('dist/build.json', JSON.stringify({ version: pkg.version, title, builtAt: new Date().toISOString() }));
console.log(`build ok: dist/ (${title})`);
