/**
 * Testes do instalador. Executam SOMENTE simulação (--dry-run) ou verificação estática — nunca --apply nesta VPS.
 * A simulação percorre a mesma lógica da execução real (todo comando mutável passa por `run`).
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { makeTmp, cleanTmp } from '../helpers/tmp.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const D = path.join(ROOT, 'deploy');
const work = await makeTmp();
after(() => cleanTmp(work));
const sandbox = { XIMPORT_PREFIX: path.join(work, 'opt/ximport'), XIMPORT_DATA: path.join(work, 'lib/ximport'), XIMPORT_CONF: path.join(work, 'etc/ximport'), XIMPORT_INSTALL_LOG: path.join(work, 'deploy.log') };
const sh = (script: string, args: string[] = [], env: Record<string, string> = {}) => {
  const r = spawnSync('bash', [path.join(D, script), ...args], { encoding: 'utf8', env: { ...process.env, ...sandbox, ...env, TERM: 'dumb' }, cwd: work, timeout: 30_000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const scripts = readdirSync(D).filter((f) => f.endsWith('.sh'));

test('todos os scripts têm sintaxe bash válida', () => {
  for (const s of scripts) assert.equal(spawnSync('bash', ['-n', path.join(D, s)]).status, 0, s);
});

test('install.sh simulado: plano completo, idempotente e sem criar nenhum arquivo', () => {
  mkdirSync(path.join(work, 'probe'), { recursive: true });
  const before = readdirSync(work).sort();
  const r = sh('install.sh');
  assert.equal(r.code, 0, r.out);
  for (const s of ['SIMULAÇÃO', 'preflight', 'docker.io docker-compose-v2', 'chown -R 1000:1000', 'XIMPORT_AUTH=password', 'docker compose -p ximport', 'up -d', '127.0.0.1:8787', 'ssh -L 8787:127.0.0.1:8787']) assert.ok(r.out.includes(s), `sem "${s}"`);
  assert.ok(r.out.includes('--exclude=./data') && r.out.includes('--exclude=./.git'), 'cópia exclui dados e .git');
  assert.deepEqual(readdirSync(work).sort(), before, 'simulação não pode criar arquivos (nem log)');
});

test('--apply exige root (guarda testada pela função, sem executar o instalador)', () => {
  if (process.getuid?.() === 0) return;
  const r = spawnSync('bash', ['-c', `source "${D}/lib.sh"; require_root`], { encoding: 'utf8' });
  assert.equal(r.status, 4); assert.match(r.stdout + r.stderr, /root/);
  const order = readFileSync(path.join(D, 'lib.sh'), 'utf8');
  assert.ok(order.indexOf('require_root') < order.indexOf('touch "$LOG_FILE"'), 'root verificado antes de qualquer escrita');
});

test('update.sh simulado: backup obrigatório ANTES da troca de release; rollback previsto', () => {
  const r = sh('update.sh');
  assert.equal(r.code, 0, r.out);
  const iBackup = r.out.indexOf('backup.sh --apply'); const iSwap = r.out.indexOf('ln -sfn');
  assert.ok(iBackup > 0 && iSwap > iBackup, 'backup antes da troca');
  assert.match(readFileSync(path.join(D, 'update.sh'), 'utf8'), /rollback/);
});

test('restore.sh exige arquivo; preserva o banco atual antes de restaurar', () => {
  assert.equal(sh('restore.sh').code, 2);
  const r = sh('restore.sh', ['--file', '/x/backup.db']);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.indexOf('pre-restore-') < r.out.indexOf('install -m 0600'), 'cópia de segurança antes da restauração');
});

test('uninstall.sh preserva dados por padrão; --purge-data é explícito; caminho inseguro é recusado', () => {
  const keep = sh('uninstall.sh');
  assert.equal(keep.code, 0, keep.out);
  assert.ok(!keep.out.includes(`rm -rf -- ${sandbox.XIMPORT_DATA}`)); assert.match(keep.out, /Preservados/);
  const purge = sh('uninstall.sh', ['--purge-data']);
  assert.ok(purge.out.includes(`rm -rf -- ${sandbox.XIMPORT_DATA}`));
  assert.equal(sh('uninstall.sh', [], { XIMPORT_PREFIX: '/' }).code, 2);
  assert.equal(sh('uninstall.sh', [], { XIMPORT_PREFIX: '/usr' }).code, 2);
});

test('scripts: sem comandos perigosos ou fora do escopo do XImport', () => {
  for (const s of scripts) {
    const t = readFileSync(path.join(D, s), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    assert.ok(!/curl[^\n|]*\|\s*(sudo\s+)?(ba)?sh/.test(t), `${s}: curl | sh`);
    assert.ok(!/\b(ufw|iptables|nft|sshd_config|cloudflared\s+(service|tunnel\s+(create|route))|resolv\.conf)\b/.test(t), `${s}: mexe em firewall/SSH/DNS`);
    for (const m of t.matchAll(/rm -rf[^\n]*/g)) assert.match(m[0], /\$\{[A-Z_]+:\?\}/, `${s}: rm -rf sem proteção de variável vazia → ${m[0]}`);
    assert.ok(!/docker\.sock/.test(t), `${s}: socket Docker`);
  }
});

test('compose/Dockerfile/.dockerignore: loopback, sem socket Docker, sem root, sem dados no contexto', () => {
  const c = readFileSync(path.join(D, 'compose.yaml'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.match(c, /"127\.0\.0\.1:8787:8787"/); assert.ok(!/docker\.sock/.test(c));
  for (const k of ['read_only: true', 'cap_drop: [ALL]', 'no-new-privileges:true', 'pids_limit']) assert.ok(c.includes(k), k);
  const df = readFileSync(path.join(D, 'Dockerfile'), 'utf8');
  assert.match(df, /USER node/); assert.match(df, /npm ci --ignore-scripts/); assert.match(df, /XIMPORT_AUTH=password/); assert.ok(!/tsx/.test(df.split('\n').filter((l) => !l.startsWith('#')).join('\n')));
  const di = readFileSync(path.join(ROOT, '.dockerignore'), 'utf8').split('\n');
  for (const x of ['data', 'node_modules', '.git', '*.db', '*.zip']) assert.ok(di.includes(x), `.dockerignore sem ${x}`);
  const env = readFileSync(path.join(D, 'ximport.env.example'), 'utf8');
  assert.match(env, /^XIMPORT_AUTH=password$/m); assert.ok(!/PASSWORD=|SECRET=\S/.test(env), 'exemplo sem segredos');
});

test('preflight.sh é somente leitura e roda sem root', () => {
  const r = sh('preflight.sh');
  assert.ok([0, 1, 2].includes(r.code ?? -1), r.out);
  assert.match(r.out, /Resumo/);
  const t = readFileSync(path.join(D, 'preflight.sh'), 'utf8');
  assert.ok(!/\brun(_sh)? /.test(t) && !/apt-get install|systemctl (start|enable|restart)/.test(t), 'preflight não altera nada');
});

test('install.sh: token inicial só na tela (nunca via log); commit do build registrado em clones', () => {
  const t = readFileSync(path.join(D, 'install.sh'), 'utf8');
  assert.ok(!/log [^\n]*bootstrap-token\)/.test(t) && !/log [^\n]*\$\(cat "\$DATA_DIR\/bootstrap-token"\)/.test(t), 'token não pode passar por log()');
  assert.match(t, /printf '[^']*Token de configuração/);
  assert.match(t, /VERSION_COMMIT/);
  assert.match(readFileSync(path.join(ROOT, '.gitattributes'), 'utf8'), /VERSION_COMMIT export-subst/);
});

test('collect-evidence.sh: somente leitura e mascara segredos', () => {
  const t = readFileSync(path.join(D, 'collect-evidence.sh'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.ok(!/\brun(_sh)? |apt-get|systemctl (start|stop|enable|restart)|docker compose[^\n]*\s(up|down|build|stop|start)\b|rm -/.test(t), 'não pode alterar nada');
  const r = spawnSync('bash', ['-c', `printf 'Token: abcdefghij123\\npassword=SegredoMuitoForte9\\n' | sed -E '${/mask\(\) \{ sed -E '([^']+)'/.exec(t)![1]}'`], { encoding: 'utf8' });
  assert.ok(!r.stdout.includes('abcdefghij123') && !r.stdout.includes('SegredoMuitoForte9'), r.stdout);
});

test('runner-setup.sh simulado: Podman rootless com usuário próprio, ACL mínima, imagem por digest, autoteste antes de ativar', () => {
  const before = readdirSync(work).sort();
  const r = sh('runner-setup.sh');
  assert.equal(r.code, 0, r.out);
  for (const s of ['SIMULAÇÃO', 'podman uidmap passt', 'useradd', 'nologin', 'enable-linger ximport-runner', 'setfacl -m u:ximport-runner:--x', 'podman pull', '@sha256:', 'User=ximport-runner', 'scripts/runner.ts watch', 'runner.ts doctor', 'selftest', 'systemctl enable --now ximport-runner', '127.0.0.1:18000-19999'])
    assert.ok(r.out.includes(s), `sem "${s}"`);
  // O executor nunca recebe acesso ao banco, à configuração do XImport, a sockets ou a root.
  assert.ok(!/setfacl[^\n]*(ximport\.db|\/etc\/ximport\b)/.test(r.out)); assert.ok(!/User=root|usermod[^\n]*(docker|sudo)/.test(r.out));
  assert.deepEqual(readdirSync(work).sort(), before, 'simulação não cria arquivos');
  const rm = sh('runner-setup.sh', ['--remove']);
  assert.equal(rm.code, 0, rm.out); assert.match(rm.out, /preservados|Executor removido/);
});
