import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planEvolution, assessDivergence } from '../../engine/evolution.ts';

const aligned = { status: 'aligned' as const, message: 'ok' };

test('evolução (bug): só os papéis necessários; proteção da produção codificada em ordem; etapas sem recurso bloqueadas', () => {
  const m = planEvolution({ title: 'Erro ao salvar pedido', category: 'bug', priority: 'normal' }, { mode: 'inteligente', baseKind: 'published', divergence: aligned });
  assert.deepEqual([...new Set(m.tasks.map((t) => t.role))].sort(), ['analyst', 'architect', 'deployment', 'developer', 'quality']);
  const by = (title: RegExp) => m.tasks.find((t) => title.test(t.title))!;
  const plan = by(/Planejar a mudança/), dev = by(/cópia de trabalho/), prev = by(/Preview privado/), rel = by(/Atualização controlada/), post = by(/pós-implantação/);
  assert.ok(plan.requiresApproval && prev.requiresApproval && rel.requiresApproval, 'aprovações humanas');
  for (const t of [dev, prev, rel, post]) assert.equal(t.state, 'blocked');
  assert.match(rel.description, /rollback/); assert.match(dev.description, /Nunca altera o sistema publicado/);
  const pos = new Map(m.tasks.map((t, i) => [t.key, i]));
  for (const t of m.tasks) for (const d of t.dependsOn) assert.ok(pos.get(d)! < pos.get(t.key)!, `ordem ${t.key}->${d}`);
  assert.ok(rel.dependsOn.includes(prev.key) && dev.dependsOn.includes(plan.key));
  assert.ok(m.sessions.length <= 5);
});

test('evolução: banco exige plano de compatibilidade/recuperação aprovado e revisão de segurança; visual exige comparação antes/depois', () => {
  const db = planEvolution({ title: 'Novo campo', category: 'database', priority: 'high' }, { mode: 'economico', baseKind: 'published', divergence: aligned });
  const comp = db.tasks.find((t) => t.role === 'database')!;
  assert.ok(comp.requiresApproval); assert.match(comp.description, /expandir → migrar → contrair/); assert.match(comp.description, /Reverter só o código/);
  assert.ok(db.tasks.some((t) => t.role === 'security'));
  assert.ok(db.sessions.length <= 3);
  const vis = planEvolution({ title: 'Novo layout', category: 'visual', priority: 'low' }, { mode: 'potencia', baseKind: 'published', divergence: aligned });
  assert.ok(vis.tasks.some((t) => /Comparação visual/.test(t.title)));
  assert.ok(!vis.tasks.some((t) => t.role === 'database' || t.role === 'security'), 'sem especialistas desnecessários');
});

test('divergência: sem publicação registrada é desconhecida; base = publicada é alinhada; diferenças são contadas', () => {
  assert.equal(assessDivergence({ kind: 'imported', snapshotId: 1 }, null, null).status, 'unknown');
  assert.equal(assessDivergence({ kind: 'published', snapshotId: 2 }, { snapshotId: 2 }, null).status, 'aligned');
  assert.equal(assessDivergence({ kind: 'development', snapshotId: 3 }, { snapshotId: 2 }, { added: 0, removed: 0, modified: 0 }).status, 'aligned');
  const d = assessDivergence({ kind: 'imported', snapshotId: 1 }, { snapshotId: 2 }, { added: 1, removed: 0, modified: 2 });
  assert.equal(d.status, 'diverged'); assert.match(d.message, /1 adicionado/);
  const warn = planEvolution({ title: 'x', category: 'feature', priority: 'normal' }, { mode: 'economico', baseKind: 'imported', divergence: d });
  assert.match(warn.tasks[0].description, /Atenção/);
});
