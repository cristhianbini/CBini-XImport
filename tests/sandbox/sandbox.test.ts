/**
 * Sandbox: política (adversarial), fila e executor com backend GRAVADOR — os "contêineres" deste teste apenas
 * escrevem arquivos sintéticos na cópia de trabalho; nenhum código importado é executado neste host.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, rm, cp, chmod, readdir, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { buildRunArgs, safeRelative, MAX_LIMITS, DEFAULT_LIMITS, type ContainerSpec, type PolicyConfig } from '../../sandbox/policy.ts';
import { validateJob, enqueue, claimNext, readResult, spoolDirs, writeAtomic, type JobRequest } from '../../sandbox/spool.ts';
import { SandboxRunner } from '../../sandbox/runner.ts';
import { RecorderBackend } from '../helpers/recorder-backend.ts';
import { createAdaptedVersion } from '../../adapt/create.ts';
import { scanProject, scanDirectory } from '../../scan/index.ts';
import { promoteSnapshot, verifySnapshot, sha256File, type ManifestFile } from '../../safe/index.ts';

const ROOT = `/tmp/opencode/ximport-test-sbx-${process.pid}`;
after(async () => { await chmodAll(ROOT); await rm(ROOT, { recursive: true, force: true }); });
async function chmodAll(dir: string): Promise<void> {
  try { await chmod(dir, 0o755); for (const n of await readdir(dir)) { const p = path.join(dir, n); if ((await lstat(p)).isDirectory()) await chmodAll(p); else await chmod(p, 0o644).catch(() => {}); } } catch { /* ausente */ }
}
async function list(root: string, rel = ''): Promise<ManifestFile[]> {
  const out: ManifestFile[] = [];
  for (const n of await readdir(path.join(root, rel))) { const r = rel ? `${rel}/${n}` : n; const st = await lstat(path.join(root, r)); if (st.isDirectory()) out.push(...await list(root, r)); else out.push({ path: r, size: st.size, sha256: await sha256File(path.join(root, r)) }); }
  return out;
}

// ---------- política ----------
const cfg: PolicyConfig = { allowedRoots: ['/data/runner/runs', '/data/runner/artifacts'], allowedImages: ['docker.io/library/node:24-bookworm-slim'], maxLimits: MAX_LIMITS };
const spec = (o: Partial<ContainerSpec> = {}): ContainerSpec => ({ name: 'ximport-job1-build', image: cfg.allowedImages[0], command: ['npm', 'run', 'build'], workdir: '/work', network: 'none',
  mounts: [{ host: '/data/runner/runs/1/work', container: '/work', readonly: false }], env: { CI: '1' }, limits: DEFAULT_LIMITS, ...o });

test('política: flags de isolamento obrigatórias sempre presentes', () => {
  const a = buildRunArgs(spec(), cfg);
  for (const f of ['--rm', '--pull=never', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--network=none', '--memory=1024m', '--memory-swap=1024m', '--pids-limit=256', '--cpus=1', '--no-hosts'])
    assert.ok(a.includes(f), `falta ${f}`);
  assert.ok(!a.some((x) => /privileged|--cap-add|--userns=host|--pid=host|--ipc=host|--network=host/.test(x)));
  assert.equal(a.at(-3), 'npm'); assert.equal(a[0], 'run');
});

test('política: recusa socket de contêiner, caminhos fora das raízes, travessia e destinos de sistema', () => {
  const bad: Partial<ContainerSpec>[] = [
    { mounts: [{ host: '/var/run/docker.sock', container: '/var/run/docker.sock', readonly: false }] },
    { mounts: [{ host: '/run/user/1000/podman/podman.sock', container: '/s', readonly: true }] },
    { mounts: [{ host: '/data/runner/runs/../../etc', container: '/work', readonly: false }] },
    { mounts: [{ host: '/data/runner/runs-outra/x', container: '/work', readonly: false }] },
    { mounts: [{ host: '/home/op', container: '/work', readonly: false }] },
    { mounts: [{ host: 'relativo', container: '/work', readonly: false }] },
    { mounts: [{ host: '/data/runner/runs/1/work', container: '/etc', readonly: false }] },
    { mounts: [{ host: '/data/runner/runs/1/work,dst=/etc', container: '/work', readonly: false }] },
  ];
  for (const b of bad) assert.throws(() => buildRunArgs(spec(b), cfg), /Montagem|montagem|Caminho|Destino|Vírgula/, JSON.stringify(b));
  assert.throws(() => buildRunArgs(spec(), { ...cfg, allowedRoots: ['/'] }), /Raiz/);
});

test('política: imagem fora da lista, credenciais no ambiente, limites excedidos, rede e portas', () => {
  assert.throws(() => buildRunArgs(spec({ image: 'docker.io/library/node:latest' }), cfg), /Imagem/);
  for (const k of ['GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'DB_PASSWORD', 'OPENAI_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) assert.throws(() => buildRunArgs(spec({ env: { [k]: 'x' } }), cfg), /credencial/);
  assert.throws(() => buildRunArgs(spec({ env: { 'A;B': 'x' } }), cfg), /inválida/);
  assert.throws(() => buildRunArgs(spec({ env: { A: 'x\ny' } }), cfg), /inválido/);
  assert.throws(() => buildRunArgs(spec({ limits: { ...DEFAULT_LIMITS, memoryMb: 99999 } }), cfg), /memoryMb/);
  assert.throws(() => buildRunArgs(spec({ limits: { ...DEFAULT_LIMITS, pids: 0 } }), cfg), /pids/);
  assert.throws(() => buildRunArgs(spec({ network: 'pasta' }), cfg), /loopback/);
  assert.throws(() => buildRunArgs(spec({ network: { named: 'host' } }), cfg), /Rede nomeada/);
  assert.throws(() => buildRunArgs(spec({ name: 'qualquer' }), cfg), /Nome/);
  assert.throws(() => buildRunArgs(spec({ network: 'pasta', publish: { hostPort: 80, containerPort: 8080 } }), cfg), /Porta/);
  const pub = buildRunArgs(spec({ network: 'pasta', publish: { hostPort: 18001, containerPort: 8080 } }), cfg);
  assert.ok(pub.includes('--publish=127.0.0.1:18001:8080'), 'publicação somente no loopback');
  assert.throws(() => safeRelative('../x')); assert.throws(() => safeRelative('/abs')); assert.equal(safeRelative('dist/'), 'dist');
});

// ---------- fila ----------
const job = (o: Partial<JobRequest> = {}): JobRequest => ({ v: 1, id: 1, kind: 'build', mode: 'apply', project: 'ref-app', adaptationHash: 'a'.repeat(64), plan: { hasTests: true, viteBase: false, outputDir: 'dist' }, artifactHash: null, port: 18001, ...o });

test('fila: pedido validado estritamente (campos extras, travessia, hash, porta, deploy sem artefato)', () => {
  assert.ok(validateJob(job()));
  assert.throws(() => validateJob({ ...job(), command: 'rm -rf /' }), /campos inesperados/);
  assert.throws(() => validateJob(job({ plan: { hasTests: true, viteBase: false, outputDir: '../../etc' } })), /inválido/);
  assert.throws(() => validateJob(job({ adaptationHash: '../x' })), /adaptationHash/);
  assert.throws(() => validateJob(job({ project: '../x' })), /project/);
  assert.throws(() => validateJob(job({ port: 22 })), /port/);
  assert.throws(() => validateJob(job({ kind: 'deploy' })), /artifactHash/);
});

test('fila: claim atômico, pedido malformado vira erro, resultado "verificado" incoerente é rebaixado', async () => {
  const data = path.join(ROOT, 'spool');
  await enqueue(data, job({ id: 7 }));
  await writeAtomic(path.join(spoolDirs(data).jobs, '8.json'), { ...job({ id: 8 }), extra: 1 });
  const a = await claimNext(data); assert.equal(a!.id, 7); assert.ok(a!.job);
  const b = await claimNext(data); assert.equal(b!.id, 8); assert.equal(b!.job, null); assert.match(b!.error!, /campos inesperados/);
  assert.equal(await claimNext(data), null);
  await writeAtomic(path.join(spoolDirs(data).results, '7.json'), { v: 1, id: 7, kind: 'build', mode: 'apply', state: 'succeeded', verified: true, summary: '', phases: [], checks: [{ id: 'x', ok: false, detail: '' }], artifact: null, release: null, evidenceSha256: null, runner: { version: '0', podman: null, rootless: null }, startedAt: '', finishedAt: '' });
  assert.equal((await readResult(data, 7))!.verified, false, 'verificação falha ⇒ nunca verificado');
});

// ---------- executor (backend gravador) ----------
const DATA = path.join(ROOT, 'data');
let adaptedHash = '';
const IMAGE = 'docker.io/library/node:24-bookworm-slim';
const mk = (b: RecorderBackend) => new SandboxRunner({ dataDir: DATA, image: IMAGE, version: 'test', backend: b, health: { attempts: 2, intervalMs: 5, fetchImpl: b.fetch } });

test('adaptação: versão adaptada independente, determinística; original intacto; script da plataforma removido', async () => {
  const tmp = path.join(ROOT, 'import-tmp');
  await cp(path.resolve(import.meta.dirname, '../../examples/reference-app'), tmp, { recursive: true });
  const snap = await promoteSnapshot(tmp, path.join(DATA, 'snapshots'), await list(tmp));
  const scan = await scanProject(await scanDirectory(path.join(snap.dir, 'tree')));
  const input = { snapshotDir: snap.dir, adaptedRoot: path.join(DATA, 'adapted'), tmpRoot: path.join(DATA, 'tmp'), scan, publicEnv: { PUBLIC_APP_TITLE: 'Pedido Fácil' }, sourceLabel: 'teste' };
  await mkdir(input.tmpRoot, { recursive: true });
  const a = await createAdaptedVersion(input);
  assert.ok(a.ok, JSON.stringify(!a.ok && a.readiness.checks.filter((c) => c.status === 'block')));
  if (!a.ok) return;
  adaptedHash = a.hash;
  assert.deepEqual(a.changes.map((c) => c.file), ['index.html', '.env.production', 'XIMPORT-ADAPTATION.md']);
  const html = await readFile(path.join(a.dir, 'tree/index.html'), 'utf8');
  assert.ok(!html.includes('gptengineer'), 'script removido na versão adaptada');
  assert.ok((await readFile(path.join(snap.dir, 'tree/index.html'), 'utf8')).includes('gptengineer'), 'original preservado');
  assert.match(await readFile(path.join(a.dir, 'tree/.env.production'), 'utf8'), /PUBLIC_APP_TITLE="Pedido Fácil"/);
  await verifySnapshot(snap.dir); await verifySnapshot(a.dir);
  const again = await createAdaptedVersion(input);
  assert.ok(again.ok && again.reused && again.hash === a.hash, 'mesma entrada ⇒ mesma versão adaptada');
  await assert.rejects(() => createAdaptedVersion({ ...input, publicEnv: { DB_PASSWORD: 'x' } }), /não permitida/);
});

test('executor: SIMULAÇÃO registra os comandos exatos e não executa nada', async () => {
  const b = new RecorderBackend(); b.rootless = null;
  const r = await mk(b).runJob(job({ id: 101, mode: 'simulate', adaptationHash: adaptedHash }));
  assert.equal(r.state, 'succeeded'); assert.equal(r.verified, false); assert.equal(b.runs.length, 0);
  assert.deepEqual(r.phases.map((p) => p.name), ['install', 'build', 'test']); assert.ok(r.phases.every((p) => p.simulated && p.argv.includes('--network=none')));
  assert.match(r.summary, /SIMULAÇÃO/);
});

test('executor: execução real exige Podman rootless', async () => {
  const b = new RecorderBackend(); b.rootless = false;
  const r = await mk(b).runJob(job({ id: 102, adaptationHash: adaptedHash }));
  assert.equal(r.state, 'failed'); assert.match(r.summary, /rootless/); assert.equal(b.runs.length, 0);
});

test('executor: build verificado gera artefato imutável e evidência com hash; o adaptado nunca é alterado', async () => {
  const b = new RecorderBackend();
  const r = await mk(b).runJob(job({ id: 103, adaptationHash: adaptedHash }));
  assert.equal(r.state, 'succeeded', r.summary); assert.equal(r.verified, true);
  assert.equal(b.runs.length, 3); assert.ok(b.runs.every((a) => a.includes('--network=none') && a.includes('--read-only')));
  const art = path.join(DATA, 'runner/artifacts', r.artifact!.hash);
  assert.equal((await verifySnapshot(art)).files.length, 2);
  const ev = await readFile(path.join(DATA, 'runner/runs/103/evidence.json'), 'utf8');
  assert.equal(createHash('sha256').update(ev).digest('hex'), r.evidenceSha256);
  assert.ok((await readResult(DATA, 103))!.verified);
  await verifySnapshot(path.join(DATA, 'adapted', adaptedHash));
  await assert.rejects(() => lstat(path.join(DATA, 'runner/runs/103/work')), 'cópia de trabalho descartada');
});

test('executor: código de saída 0 NÃO basta — saída ausente, resíduo da plataforma, credencial ou link simbólico reprovam', async () => {
  for (const [i, s, re] of [[104, 'nodist', /output/], [105, 'platform', /platform/], [106, 'secret', /secrets/], [107, 'symlink', /output|index/]] as const) {
    const b = new RecorderBackend(); b.scenario = s;
    const r = await mk(b).runJob(job({ id: i, adaptationHash: adaptedHash }));
    assert.equal(r.state, 'failed', s); assert.equal(r.verified, false); assert.equal(r.artifact, null); assert.match(r.summary, re, s);
  }
});

test('executor: falha de teste interrompe o pipeline; tempo esgotado é registrado', async () => {
  const b = new RecorderBackend(); b.scenario = 'testfail';
  const r = await mk(b).runJob(job({ id: 108, adaptationHash: adaptedHash }));
  assert.equal(r.state, 'failed'); assert.match(r.summary, /"test"/);
  assert.match(await readFile(path.join(DATA, 'runner/runs', r.phases[2].logFile!), 'utf8'), /not ok 1/);
  const h = new RecorderBackend(); h.scenario = 'hang';
  const t = await mk(h).runJob(job({ id: 109, adaptationHash: adaptedHash }));
  assert.equal(t.state, 'failed'); assert.ok(t.phases[1].timedOut); assert.equal(t.phases.length, 2);
});

test('implantação: health check confirma o artefato; falha volta sozinha à release anterior; rollback explícito', async () => {
  const b = new RecorderBackend(); const run = mk(b);
  const b1 = await run.runJob(job({ id: 110, adaptationHash: adaptedHash }));
  const sim = await run.runJob(job({ id: 111, kind: 'deploy', mode: 'simulate', adaptationHash: adaptedHash, artifactHash: b1.artifact!.hash }));
  assert.equal(sim.verified, false); assert.match(sim.summary, /SIMULAÇÃO/); assert.equal(b.serving.size, 0);
  const d1 = await run.runJob(job({ id: 112, kind: 'deploy', adaptationHash: adaptedHash, artifactHash: b1.artifact!.hash }));
  assert.equal(d1.state, 'succeeded', d1.summary); assert.ok(d1.verified); assert.equal(b.serving.get(18001), b1.artifact!.hash);
  const startArgs = b.runs.at(-1)!;
  assert.ok(startArgs.includes('--publish=127.0.0.1:18001:8080') && startArgs.includes('--read-only') && startArgs.some((a) => a.endsWith('dst=/site,ro')));
  // segundo artefato (conteúdo diferente) que não passa no health check
  const tmp = path.join(ROOT, 'art2'); await mkdir(tmp, { recursive: true }); await writeFile(path.join(tmp, 'index.html'), '<html>v2</html>');
  const a2 = await promoteSnapshot(tmp, path.join(DATA, 'runner/artifacts'), await list(tmp));
  b.failHealthFor.add(a2.id);
  const d2 = await run.runJob(job({ id: 113, kind: 'deploy', adaptationHash: adaptedHash, artifactHash: a2.id }));
  assert.equal(d2.state, 'failed'); assert.ok(d2.release!.rolledBack); assert.equal(b.serving.get(18001), b1.artifact!.hash, 'release anterior restaurada');
  b.failHealthFor.clear();
  const d3 = await run.runJob(job({ id: 114, kind: 'deploy', adaptationHash: adaptedHash, artifactHash: a2.id }));
  assert.ok(d3.verified); assert.equal(b.serving.get(18001), a2.id);
  const rb = await run.runJob(job({ id: 115, kind: 'rollback', adaptationHash: adaptedHash, artifactHash: null }));
  assert.ok(rb.verified, rb.summary); assert.equal(b.serving.get(18001), b1.artifact!.hash, 'rollback volta ao artefato anterior');
  const none = await mk(new RecorderBackend()).runJob(job({ id: 116, kind: 'rollback', project: 'outro', adaptationHash: adaptedHash, artifactHash: null }));
  assert.equal(none.state, 'failed'); assert.match(none.summary, /release anterior/);
});

test('autoteste de isolamento: sondas passam pela política; barreira que falha reprova', async () => {
  const good = { isolation: JSON.stringify({ capEff: '0000000000000000', noNewPrivs: '1', writeRoot: 'EROFS', writeWork: 'ok', dockerSock: [], hostEtc: false, net: 'ENETUNREACH', dns: 'EAI_AGAIN' }), memory: '', pids: JSON.stringify({ ok: 31, fail: 89 }) } as Record<string, string>;
  const b = new RecorderBackend();
  b.respond = (name) => { const id = name.replace('ximport-selftest-', ''); return id === 'timeout' ? { exitCode: null, stdout: '', stderr: '', timedOut: true } : { exitCode: id === 'memory' ? 137 : 0, stdout: good[id], stderr: '', timedOut: false }; };
  const ok = await mk(b).selftest();
  assert.deepEqual(ok.map((r) => [r.id, r.ok]), [['isolation', true], ['memory', true], ['pids', true], ['timeout', true]], JSON.stringify(ok));
  assert.ok(b.runs.every((a) => a.includes('--network=none') && a.includes('--cap-drop=ALL')));
  good.isolation = JSON.stringify({ capEff: '00000000a80425fb', noNewPrivs: '0', writeRoot: 'ESCREVEU', writeWork: 'ok', dockerSock: ['/var/run/docker.sock'], hostEtc: false, net: 'CONECTOU', dns: 'RESOLVEU' });
  good.memory = 'ALOCOU 1024 MiB';
  const bad = await mk(b).selftest();
  assert.equal(bad.find((r) => r.id === 'isolation')!.ok, false); assert.match(bad[0].detail, /capabilities.*socket.*internet/);
  assert.equal(bad.find((r) => r.id === 'memory')!.ok, false);
  const nr = new RecorderBackend(); nr.rootless = false;
  assert.equal((await mk(nr).selftest())[0].ok, false);
});

test('reconciliação após reinício: volta a servir a release vigente (e só ela) com health check', async () => {
  const b = new RecorderBackend(); const run = mk(b);
  const built = await run.runJob(job({ id: 120, project: 'reboot', adaptationHash: adaptedHash }));
  await run.runJob(job({ id: 121, kind: 'deploy', project: 'reboot', port: 18050, adaptationHash: adaptedHash, artifactHash: built.artifact!.hash }));
  const fresh = new RecorderBackend(); // "reboot": nenhum contêiner rodando
  const res = await mk(fresh).restoreReleases();
  const mine = res.find((r) => r.project === 'reboot')!;
  assert.ok(mine.ok, mine.detail); assert.equal(fresh.serving.get(18050), built.artifact!.hash);
});
