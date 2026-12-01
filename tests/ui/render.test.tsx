/* @jsxRuntime automatic */
/**
 * Renderização real dos componentes React (react-dom/server) com o JSON produzido pela API real.
 * Não substitui teste em navegador (pendente — ver docs/testing.md), mas pega a classe de erro da 0.2.0
 * (ReferenceError em runtime que o build não acusou) e divergências de contrato API ↔ UI.
 * Executar: npm run test:ui
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { renderToString } from 'react-dom/server';
import { buildApp } from '../../api/server.ts';
import { loadConfig } from '../../api/config.ts';
import type { ProjectDetail, HealthData, ImportItem } from '../../api/contract.ts';
import { fixtureZip } from '../helpers/fixture.ts';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem() {} };
(globalThis as unknown as { window: unknown }).window = { location: { hash: '' }, addEventListener() {}, removeEventListener() {}, setInterval() { return 0; }, clearInterval() {} };

const { SummaryTab, EngineeringTab, FindingsTab, EnvTab, VersionsTab, PlanTab } = await import('../../app/src/pages/ProjectDetailPage.tsx');
const { Sidebar } = await import('../../app/src/components/Sidebar.tsx');
const { App } = await import('../../app/src/App.tsx');
const { EngineeringPage } = await import('../../app/src/pages/EngineeringPage.tsx');
const { FreeValuePage } = await import('../../app/src/pages/FreeValuePage.tsx');
const { ProjectEngineering } = await import('../../app/src/pages/ProjectEngineering.tsx');
const { AuthGate } = await import('../../app/src/components/AuthGate.tsx');
const { ProjectEvolution } = await import('../../app/src/pages/ProjectEvolution.tsx');
const { FV } = await import('../../app/src/i18n/freevalue.ts');

const work = await makeTmp();
after(() => cleanTmp(work));

async function realDetail(): Promise<{ detail: ProjectDetail; health: HealthData }> {
  const dataDir = path.join(work, 'ui');
  const cfg = loadConfig({ dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 'snapshots'), uploadsDir: path.join(dataDir, 'uploads'), appDir: path.join(dataDir, 'app'), storageReserveBytes: 0 });
  await mkdir(cfg.appDir, { recursive: true }); await writeFile(path.join(cfg.appDir, 'index.html'), '<!doctype html>');
  const { app, close } = await buildApp(cfg);
  try {
    const zip = await fixtureZip();
    const body = Buffer.concat([Buffer.from('--fx\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\n'), zip, Buffer.from('\r\n--fx--\r\n')]);
    const r = await app.inject({ method: 'POST', url: '/api/imports/upload', payload: body, headers: { 'content-type': 'multipart/form-data; boundary=fx', 'x-ximport-request': '1' } });
    const id = JSON.parse(r.payload).importId as number;
    let it: ImportItem;
    do { it = JSON.parse((await app.inject({ method: 'GET', url: `/api/imports/${id}` })).payload); await new Promise((x) => setTimeout(x, 10)); } while (!['completed', 'failed', 'rejected'].includes(it.state));
    const detail = JSON.parse((await app.inject({ method: 'GET', url: `/api/projects/${it.projectSlug}` })).payload) as ProjectDetail;
    const health = JSON.parse((await app.inject({ method: 'GET', url: '/api/health' })).payload) as HealthData;
    return { detail, health };
  } finally { await close(); }
}

const { detail, health } = await realDetail();
const cur = detail.current!;

test('App: renderização inicial sem erros de runtime (classe do bug "Github is not defined")', () => {
  const html = renderToString(<App />);
  assert.match(html, /CBini XImport/);
});

test('Sidebar mostra a versão e o armazenamento vindos da API (sem números fixos)', () => {
  const html = renderToString(<Sidebar active="projects" onChange={() => {}} health={health} open={false} onClose={() => {}} />);
  assert.ok(html.includes(`v${health.version}`));
  assert.ok(!/127 testes|0 deps|v0\.2\.0/.test(html));
});

test('abas do projeto renderizam com o JSON real da API', () => {
  const summary = renderToString(<SummaryTab caps={cur.diagnostic!.capabilities} limitations={cur.diagnostic!.limitations} />);
  assert.match(summary, /Frontend \(SPA\)/); assert.match(summary, /title="[^"]+"/, 'dicas nos indicadores');
  const eng = renderToString(<EngineeringTab detail={detail} />);
  for (const t of ['Classificação arquitetural', 'Inventário de tecnologias', 'React', 'Supabase', 'Distribuição por linguagem', 'Gateway de IA da Lovable']) assert.ok(eng.includes(t), `Engenharia sem "${t}"`);
  const fin = renderToString(<FindingsTab findings={cur.findings} />);
  assert.ok(cur.findings.every((f) => fin.includes(f.code)));
  const env = renderToString(<EnvTab env={cur.env} />);
  assert.ok(cur.env.every((e) => env.includes(e.name)));
  const plan = renderToString(<PlanTab plan={cur.plan} />);
  assert.ok(cur.plan.every((s) => plan.includes(s.id)));
  const ver = renderToString(<VersionsTab detail={detail} slug={detail.project.slug} onMakeCurrent={() => {}} />);
  assert.match(ver, /vigente/); assert.match(ver, /Impacto de uma exclusão/);
});

test('páginas novas renderizam sem erro de runtime (Central de Engenharia, FreeValue, missões, autenticação)', () => {
  assert.match(renderToString(<EngineeringPage />), /Carregando a Central/);
  const fv = renderToString(<FreeValuePage health={health} />);
  assert.match(fv, /CBini FreeValue/); assert.match(fv, /A tecnologia é nossa contribuição/);
  assert.match(renderToString(<ProjectEngineering slug="x" />), /Iniciar engenharia/);
  assert.match(renderToString(<AuthGate><p>painel</p></AuthGate>), /Conectando/);
  assert.match(renderToString(<ProjectEvolution slug="x" />), /Carregando evolução/);
});

test('i18n FreeValue: pt, en e es têm exatamente as mesmas chaves', () => {
  const keys = (o: unknown, p = ''): string[] => (o && typeof o === 'object' && !Array.isArray(o)) ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, `${p}${k}.`)) : [p];
  const pt = keys(FV.pt).sort();
  assert.deepEqual(keys(FV.en).sort(), pt); assert.deepEqual(keys(FV.es).sort(), pt);
  assert.equal(FV.en.manifesto.paras.length, FV.pt.manifesto.paras.length);
});

test('aba Adaptação e implantação renderiza com JSON real (prontidão, versão adaptada, simulação e build verificado)', async () => {
  const { ProjectAdaptation } = await import('../../app/src/pages/ProjectAdaptation.tsx');
  const { buildZip } = await import('../helpers/zipbuilder.ts');
  const { RecorderBackend } = await import('../helpers/recorder-backend.ts');
  const { SandboxRunner } = await import('../../sandbox/runner.ts');
  const { claimNext } = await import('../../sandbox/spool.ts');
  const { readdir, readFile, lstat } = await import('node:fs/promises');
  const dataDir = path.join(work, 'ui-adapt');
  const cfg = loadConfig({ dataDir, dbFile: path.join(dataDir, 'x.db'), snapshotsDir: path.join(dataDir, 'snapshots'), uploadsDir: path.join(dataDir, 'uploads'), appDir: path.join(dataDir, 'app'), storageReserveBytes: 0 });
  await mkdir(cfg.appDir, { recursive: true }); await writeFile(path.join(cfg.appDir, 'index.html'), '<!doctype html>');
  const { app, close } = await buildApp(cfg);
  try {
    const ref = path.resolve(import.meta.dirname, '../../examples/reference-app');
    const list = async (rel = ''): Promise<{ name: string; data: string }[]> => (await Promise.all((await readdir(path.join(ref, rel))).map(async (n) => { const r = rel ? `${rel}/${n}` : n; return (await lstat(path.join(ref, r))).isDirectory() ? list(r) : [{ name: `ref/${r}`, data: await readFile(path.join(ref, r), 'utf8') }]; }))).flat();
    const zip = buildZip(await list());
    const body = Buffer.concat([Buffer.from('--fx\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\n'), zip, Buffer.from('\r\n--fx\r\nContent-Disposition: form-data; name="name"\r\n\r\nPedido\r\n--fx--\r\n')]);
    const h = { 'x-ximport-request': '1', 'content-type': 'application/json' };
    const up = JSON.parse((await app.inject({ method: 'POST', url: '/api/imports/upload', payload: body, headers: { 'x-ximport-request': '1', 'content-type': 'multipart/form-data; boundary=fx' } })).payload);
    let it: ImportItem;
    do { await new Promise((r) => setTimeout(r, 10)); it = JSON.parse((await app.inject({ method: 'GET', url: `/api/imports/${up.importId}` })).payload); } while (!['completed', 'failed', 'rejected'].includes(it.state));
    const slug = it.projectSlug!;
    const a = JSON.parse((await app.inject({ method: 'POST', url: `/api/projects/${slug}/adaptations`, payload: JSON.stringify({ publicEnv: { PUBLIC_APP_TITLE: 'Pedido' } }), headers: h })).payload);
    await app.inject({ method: 'POST', url: `/api/projects/${slug}/jobs`, payload: JSON.stringify({ adaptationId: a.id, kind: 'build', mode: 'simulate' }), headers: h });
    const real = JSON.parse((await app.inject({ method: 'POST', url: `/api/projects/${slug}/jobs`, payload: JSON.stringify({ adaptationId: a.id, kind: 'build', mode: 'apply' }), headers: h })).payload);
    await app.inject({ method: 'POST', url: `/api/projects/${slug}/jobs/${real.id}/decision`, payload: JSON.stringify({ approve: true }), headers: h });
    const b = new RecorderBackend();
    const runner = new SandboxRunner({ dataDir, image: 'docker.io/library/node:24-bookworm-slim', version: 'ui', backend: b });
    for (let c = await claimNext(dataDir); c; c = await claimNext(dataDir)) await runner.runJob(c.job!);
    await app.inject({ method: 'POST', url: `/api/projects/${slug}/jobs`, payload: JSON.stringify({ adaptationId: a.id, kind: 'build', mode: 'apply' }), headers: h });
    const o = JSON.parse((await app.inject({ method: 'GET', url: `/api/projects/${slug}/adaptation` })).payload);
    const html = renderToString(<ProjectAdaptation slug={slug} initial={o} />);
    for (const re of [/Stack de referência/, /Adaptação #/, /Simulação/, /Execução real/, /Verificado/, /Aguardando aprovação/, /Aprovar execução real/, /Solicitar implantação em homologação/, /Executor indisponível/, /index\.html/]) assert.match(html, re);
    assert.match(renderToString(<ProjectAdaptation slug="x" />), /Carregando adaptação/);
  } finally { await close(); }
});
