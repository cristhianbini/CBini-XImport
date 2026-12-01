/**
 * Auditoria de segredos dos arquivos VERSIONÁVEIS do próprio XImport (respeita as exclusões do .gitignore principais).
 * Usa o mesmo detector do produto. Nunca imprime valores — só tipo, arquivo e linha. Saída ≠ 0 se houver achado crítico/alto.
 * Uso: node scripts/secrets-audit.ts            → arquivos atuais
 *      node scripts/secrets-audit.ts --history  → TODOS os blobs de todo o histórico Git (antes de qualquer push)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { scanSecrets } from '../scan/secrets.ts';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SKIP = new Set(['node_modules', 'data', 'app/dist', 'logs', 'test-results', 'backups', '.git']);
// Fixtures sintéticas contêm canários de propósito (valores falsos para provar que nada vaza).
const SYNTHETIC = /^tests\/(fixtures|helpers)\//;
const texts = new Map<string, string>();
const flagged: string[] = [];
function walk(rel: string) {
  for (const n of readdirSync(path.join(ROOT, rel))) {
    const r = rel ? `${rel}/${n}` : n;
    if (SKIP.has(r)) continue;
    const st = statSync(path.join(ROOT, r));
    if (st.isDirectory()) walk(r);
    else if (st.size < 1024 * 1024) {
      if (/(^|\/)\.env(\.|$)/.test(n) && !SYNTHETIC.test(r) && !r.endsWith('.example')) flagged.push(`${r}: arquivo .env real no repositório`);
      if (/\.(pem|key|p12|pfx|db|zip)$/.test(n)) flagged.push(`${r}: arquivo sensível/binário que não deve ser versionado`);
      texts.set(r, readFileSync(path.join(ROOT, r), 'utf8'));
    }
  }
}
if (process.argv.includes('--history')) {
  // git rev-list --all --objects lista todo blob já versionado; lemos cada um com git cat-file (sem checkout).
  const objs = execFileSync('git', ['rev-list', '--all', '--objects'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
  const seenBlobs = new Set<string>();
  for (const line of objs) {
    const [sha, ...rest] = line.split(' '); const file = rest.join(' ');
    if (!file || seenBlobs.has(sha)) continue;
    if (execFileSync('git', ['cat-file', '-t', sha], { cwd: ROOT, encoding: 'utf8' }).trim() !== 'blob') continue;
    seenBlobs.add(sha);
    if (/^(data|logs|backups|node_modules|app\/dist)\//.test(file) || /\.(db|zip|pem|key|p12|pfx)$/.test(file) || (/(^|\/)\.env(\.|$)/.test(file) && !SYNTHETIC.test(file) && !file.endsWith('.example'))) flagged.push(`${file}: arquivo que nunca deveria ter sido versionado (blob ${sha.slice(0, 8)})`);
    const size = Number(execFileSync('git', ['cat-file', '-s', sha], { cwd: ROOT, encoding: 'utf8' }).trim());
    if (size < 1024 * 1024) texts.set(`${file}@${sha.slice(0, 8)}`, execFileSync('git', ['cat-file', 'blob', sha], { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 }));
  }
  console.log(`histórico: ${seenBlobs.size} blob(s) em ${execFileSync('git', ['rev-list', '--all', '--count'], { cwd: ROOT, encoding: 'utf8' }).trim()} commit(s)`);
} else walk('');
// Em tests/ só é ignorada a linha que contém marcador explícito de valor sintético.
const CANARY_LINE = /CANARY|FAKE_|\.repeat\(/;
const lineOf = (file: string, n?: number) => (n ? (texts.get(file) ?? '').split('\n')[n - 1] ?? '' : '');
const plain = (f?: string) => (f ?? '').replace(/@[0-9a-f]{8}$/, '');
const findings = scanSecrets(texts).filter((f) => f.severity !== 'info' && !SYNTHETIC.test(plain(f.file)) && !(plain(f.file).startsWith('tests/') && CANARY_LINE.test(lineOf(f.file!, f.line))));
for (const f of findings) console.log(`${f.severity.padEnd(8)} ${f.code.padEnd(34)} ${f.file}:${f.line ?? ''}`);
for (const x of flagged) console.log(`arquivo  ${x}`);
console.log(`\n${texts.size} arquivo(s) verificados · ${findings.length} achado(s) · ${flagged.length} arquivo(s) indevido(s)`);
process.exit(findings.some((f) => f.severity === 'critical' || f.severity === 'high') || flagged.length ? 1 : 0);
