/** Adaptação: transformações determinísticas, prontidão (bloqueios com motivo) e diff mostrado ao operador. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { removePlatformScripts, removeLovableTagger, publicEnvFile } from '../../adapt/transforms.ts';
import { assessReadiness } from '../../adapt/readiness.ts';
import { lineDiff } from '../../adapt/diff.ts';
import { scanProject, scanDirectory } from '../../scan/index.ts';

const FIX = path.resolve(import.meta.dirname, '../fixtures');

test('remove o script da plataforma preservando o resto do HTML (inclusive a indentação)', () => {
  const html = '<body>\n    <script type="module" src="/src/main.tsx"></script>\n    <script src="https://cdn.gpteng.co/gptengineer.js" type="module"></script>\n  </body>\n';
  const r = removePlatformScripts(html);
  assert.equal(r.removed, 1);
  assert.equal(r.html, '<body>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n');
  assert.equal(removePlatformScripts('<script src="/app.js"></script>').removed, 0, 'scripts da aplicação ficam');
});

test('lovable-tagger: removido no formato conhecido; formato desconhecido não é tocado', () => {
  const vite = readFileSync(path.join(FIX, 'lovable-app/vite.config.ts'), 'utf8');
  const r = removeLovableTagger(vite);
  assert.ok(r.changed); assert.ok(!/componentTagger|lovable-tagger/.test(r.text)); assert.match(r.text, /plugins: \[react\(\)\]/);
  const odd = "import { componentTagger } from 'lovable-tagger';\nconst p = [componentTagger({ x: 1 })];\n";
  const o = removeLovableTagger(odd);
  assert.equal(o.changed, false); assert.equal(o.text, odd);
});

test('.env.production: só variáveis públicas permitidas; valores com quebra de linha recusados', () => {
  assert.equal(publicEnvFile({ VITE_API: 'https://x' }, ['VITE_API']).split('\n')[1], 'VITE_API="https://x"');
  assert.throws(() => publicEnvFile({ VITE_API: 'x' }, []), /não permitida/);
  assert.throws(() => publicEnvFile({ SECRET_KEY: 'x' }, ['SECRET_KEY']), /não permitida/);
  assert.throws(() => publicEnvFile({ VITE_A: 'a\nVITE_B=b' }, ['VITE_A']), /inválido/);
});

test('prontidão: app Lovable com Supabase é bloqueado com motivo; app de referência é suportado', async () => {
  const lov = await scanProject(await scanDirectory(path.join(FIX, 'lovable-app')));
  const r = assessReadiness(lov, { packageJson: readFileSync(path.join(FIX, 'lovable-app/package.json'), 'utf8'), viteConfig: null });
  assert.equal(r.supported, false);
  assert.ok(r.checks.find((c) => c.id === 'backend')!.status === 'block');
  const refDir = path.resolve(import.meta.dirname, '../../examples/reference-app');
  const ref = assessReadiness(await scanProject(await scanDirectory(refDir)), { packageJson: readFileSync(path.join(refDir, 'package.json'), 'utf8'), viteConfig: null });
  assert.ok(ref.supported, JSON.stringify(ref.checks.filter((c) => c.status === 'block')));
  assert.deepEqual(ref.plan!.install, ['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund']);
  assert.equal(assessReadiness(lov, { packageJson: null, viteConfig: null }).checks.find((c) => c.id === 'manifest')!.status, 'block');
});

test('diff de linhas: mostra remoções/adições com contexto e resume arquivos enormes', () => {
  const a = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].join('\n');
  const b = ['a', 'b', 'c', 'd', 'X', 'f', 'g', 'h', 'i'].join('\n');
  const d = lineDiff(a, b, 1);
  assert.deepEqual(d.lines.filter((l) => l.op !== ' ').map((l) => l.op + l.text), ['-e', '+X']);
  assert.ok(d.lines.some((l) => l.text === '…'));
  assert.ok(lineDiff('x\n'.repeat(5000), 'y', 3, 4000).truncated);
});
