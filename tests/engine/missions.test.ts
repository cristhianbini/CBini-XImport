import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planMission, canTransition, deriveMissionState, roleForStep } from '../../engine/missions.ts';
import { initialMemory } from '../../engine/memory.ts';
import { scanProject, scanDirectory } from '../../scan/index.ts';
import { FIXTURE, CANARIES } from '../helpers/fixture.ts';

const scan = await scanProject(await scanDirectory(FIXTURE));

test('missão: plano vira tarefas com preparação, dependências válidas, sem ciclos e revisão de segurança final', () => {
  const m = planMission(scan.plan, { mode: 'inteligente', arch: scan.architecture });
  const keys = new Set(m.tasks.map((t) => t.key));
  assert.equal(m.tasks[0].role, 'analyst'); assert.equal(m.tasks[1].role, 'architect'); assert.ok(m.tasks[1].requiresApproval);
  assert.equal(m.tasks.at(-1)!.role, 'security');
  for (const t of m.tasks) for (const d of t.dependsOn) assert.ok(keys.has(d), `${t.key} depende de ${d} inexistente`);
  // ordem topológica: toda dependência aparece antes
  const pos = new Map(m.tasks.map((t, i) => [t.key, i]));
  for (const t of m.tasks) for (const d of t.dependsOn) assert.ok(pos.get(d)! < pos.get(t.key)!, `ciclo/ordem inválida ${t.key}→${d}`);
  assert.ok(!m.tasks.some((t) => /revisar o relatório/i.test(t.title)), 'passo coberto pela preparação');
});

test('missão: tarefas que exigem cópia de trabalho/sandbox nascem bloqueadas com motivo (nada simulado)', () => {
  const m = planMission(scan.plan, { mode: 'economico' });
  const dev = m.tasks.filter((t) => t.role === 'developer');
  assert.ok(dev.length > 0);
  for (const t of dev) { assert.equal(t.state, 'blocked'); assert.match(t.blockedReason!, /sandbox/); }
  const withSandbox = planMission(scan.plan, { mode: 'economico', sandboxAvailable: true });
  assert.ok(withSandbox.tasks.filter((t) => t.role === 'developer').every((t) => t.state === 'pending'));
});

test('modalidades: Econômico ≤ 3 sessões, Inteligente ≤ 5, Potência ≤ 8; só papéis com tarefa; personalizado respeitado', () => {
  const sizes = Object.fromEntries((['economico', 'inteligente', 'potencia'] as const).map((mode) => [mode, planMission(scan.plan, { mode }).sessions]));
  assert.ok(sizes.economico.length <= 3 && sizes.inteligente.length <= 5 && sizes.potencia.length <= 8);
  const m = planMission(scan.plan, { mode: 'potencia' });
  const used = new Set(m.tasks.map((t) => t.role));
  assert.deepEqual(new Set(m.sessions.flatMap((s) => s.roles)), used, 'nenhum agente sem tarefa');
  const c = planMission(scan.plan, { mode: 'personalizado', customGroups: [['analyst', 'architect', 'database', 'security'], ['developer', 'quality', 'infrastructure', 'deployment']] });
  assert.ok(c.sessions.length <= 2);
  for (const t of c.tasks) assert.ok(c.sessions.find((s) => s.index === t.session)!.roles.includes(t.role));
});

test('transições: dependências e aprovação são exigidas; bloqueada só pode ser pulada/cancelada', () => {
  assert.equal(canTransition('pending', 'complete_manual', { requiresApproval: false, depsDone: false }).ok, false);
  assert.equal(canTransition('pending', 'complete_manual', { requiresApproval: true, depsDone: true }).ok, false);
  assert.deepEqual(canTransition('approved', 'complete_manual', { requiresApproval: true, depsDone: true }), { ok: true, to: 'done' });
  assert.equal(canTransition('blocked', 'approve', { requiresApproval: false, depsDone: true }).ok, false);
  assert.equal(canTransition('blocked', 'skip', { requiresApproval: false, depsDone: true }).ok, true);
  assert.equal(deriveMissionState('planned', [{ state: 'done' }, { state: 'skipped' }]), 'completed');
  assert.equal(deriveMissionState('paused', [{ state: 'done' }]), 'paused');
  assert.equal(deriveMissionState('planned', [{ state: 'pending' }, { state: 'done' }]), 'active');
});

test('atribuição de papéis por passo é explícita', () => {
  const st = (title: string, capability: string | null, phaseTitle = '') => roleForStep({ id: 'S1', phase: 1, phaseTitle, title, description: '', capability, effort: 'S', requiresApproval: false });
  assert.equal(st('Definir modalidade de destino', null), 'architect');
  assert.equal(st('Rotacionar credenciais expostas', 'secrets'), 'security');
  assert.equal(st('Aplicar migrations em staging', 'data'), 'database');
  assert.equal(st('Planejar migração de usuários', 'auth'), 'database');
  assert.equal(st('Implementar autenticação própria', 'auth'), 'developer');
  assert.equal(st('Configurar proxy reverso e health check', 'frontend'), 'infrastructure');
  assert.equal(st('Validar SSR no sandbox', 'frontend'), 'quality');
  assert.equal(st('Publicação controlada com plano de rollback', null), 'deployment');
});

test('memória inicial: fatos do diagnóstico, pendências explícitas, sem segredos nem conteúdo do projeto como instrução', () => {
  const docs = initialMemory(scan, { projectName: 'Fixture', snapshotHash: 'a'.repeat(64), source: 'zip' });
  assert.match(docs.business_rules, /Pendente/);
  assert.match(docs.architecture, /Renderização: spa/);
  assert.match(docs.handoff, /dados não confiáveis/);
  for (const d of Object.values(docs)) for (const c of CANARIES) assert.ok(!d.includes(c), c);
});
