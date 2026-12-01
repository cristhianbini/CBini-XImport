import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTask } from '../../engine/runner.ts';
import type { EngineTask } from '../../engine/types.ts';
import { SyntheticEngine } from '../helpers/synthetic-engine.ts';

const task = (budget: Partial<EngineTask['budget']> = {}): EngineTask => ({
  id: 't', agent: 'analyst', model: { provider: 'p', model: 'm' },
  scope: { projectId: 1, workDir: '', memoryDir: '', network: 'none', allowSourceCode: false, permissions: [{ tool: '*', effect: 'deny' }] },
  budget: { timeoutMs: 2000, ...budget }, instructions: 'x', untrustedContext: [],
});

test('runner: sucesso com consumo somado, entregável válido aceito e inválido descartado', async () => {
  const e = new SyntheticEngine(() => [
    { type: 'progress', step: 'lendo diagnóstico' }, { type: 'usage', inputTokens: 100, outputTokens: 50, costUsd: 0.01 },
    { type: 'artifact', doc: 'briefing', content: '# Briefing' }, { type: 'artifact', doc: 'qualquer-coisa', content: 'x' },
    { type: 'usage', inputTokens: 10, outputTokens: 5, costUsd: 0.002 }, { type: 'finished', outcome: 'succeeded', summary: 'ok' },
  ]);
  const r = await runTask(e, task());
  assert.equal(r.state, 'succeeded'); assert.equal(r.tokensIn + r.tokensOut, 165); assert.ok(Math.abs(r.costUsd - 0.012) < 1e-9);
  assert.deepEqual(r.artifacts.map((a) => a.doc), ['briefing']);
});

test('runner: orçamento de tokens e de custo excedidos cancelam no provedor e descartam entregáveis', async () => {
  const e = new SyntheticEngine(() => [{ type: 'artifact', doc: 'briefing', content: 'parcial' }, { type: 'usage', inputTokens: 900, outputTokens: 200 }, { type: 'finished', outcome: 'succeeded' }]);
  const r = await runTask(e, task({ maxTokens: 1000 }));
  assert.equal(r.state, 'budget_exceeded'); assert.deepEqual(e.cancelled, ['syn-1']); assert.equal(r.artifacts.length, 0);
  const c = await runTask(new SyntheticEngine(() => [{ type: 'usage', inputTokens: 1, outputTokens: 1, costUsd: 5 }, { type: 'finished', outcome: 'succeeded' }]), task({ maxCostUsd: 2 }));
  assert.equal(c.state, 'budget_exceeded');
});

test('runner: timeout e cancelamento pelo operador encerram e cancelam no provedor', async () => {
  const e = new SyntheticEngine(() => 'hang');
  const r = await runTask(e, task({ timeoutMs: 50 }));
  assert.equal(r.state, 'timeout'); assert.equal(e.cancelled.length, 1);
  const ctl = new AbortController();
  const e2 = new SyntheticEngine(() => 'hang');
  const p = runTask(e2, task(), { signal: ctl.signal });
  setTimeout(() => ctl.abort(), 20);
  assert.equal((await p).state, 'cancelled'); assert.equal(e2.cancelled.length, 1);
});

test('runner: toda permissão é negada por padrão; falha do provedor vira failed', async () => {
  const e = new SyntheticEngine(() => [{ type: 'permission', request: { tool: 'bash', detail: 'rm -rf' } }, { type: 'finished', outcome: 'succeeded', summary: 's' }]);
  const r = await runTask(e, task());
  assert.deepEqual(e.permissionAnswers, [false]); assert.equal(r.state, 'succeeded');
  const bad = { ...new SyntheticEngine(() => []), start: async () => { throw new Error('provedor fora do ar'); } } as unknown as SyntheticEngine;
  const f = await runTask(bad, task());
  assert.equal(f.state, 'failed'); assert.match(f.error!, /fora do ar/);
});
