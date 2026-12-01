import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS, ROLES, pickModel, UnavailableEngine } from '../../engine/agents.ts';
import type { ModelInfo } from '../../engine/types.ts';

test('equipes: cada modo cobre os 8 papéis exatamente uma vez, com menos execuções nos modos econômicos', () => {
  for (const [mode, groups] of Object.entries(GROUPS)) {
    const flat = groups.flat();
    assert.equal(new Set(flat).size, ROLES.length, mode);
    assert.equal(flat.length, ROLES.length, mode);
  }
  assert.ok(GROUPS.economico.length < GROUPS.inteligente.length && GROUPS.inteligente.length < GROUPS.potencia.length);
});

test('seleção de modelo usa o catálogo real; sem modelos com ferramentas → null (nada simulado)', () => {
  const cat: ModelInfo[] = [
    { provider: 'p', model: 'small', label: 'S', costTier: 'low', capabilities: ['tools'] },
    { provider: 'p', model: 'mid', label: 'M', costTier: 'medium', capabilities: ['tools'] },
    { provider: 'p', model: 'big', label: 'B', costTier: 'high', capabilities: ['tools', 'reasoning'] },
    { provider: 'p', model: 'notools', label: 'X', costTier: 'low', capabilities: [] },
  ];
  assert.equal(pickModel(cat, 'deep', 'economico')!.model, 'small');
  assert.equal(pickModel(cat, 'light', 'potencia')!.model, 'big');
  assert.equal(pickModel(cat, 'deep', 'inteligente')!.model, 'big');
  assert.equal(pickModel(cat, 'standard', 'inteligente')!.model, 'mid');
  assert.equal(pickModel([cat[3]], 'deep', 'potencia'), null);
});

test('motor indisponível é honesto: status false e start recusa', async () => {
  const e = new UnavailableEngine();
  assert.equal((await e.status()).available, false);
  await assert.rejects(() => e.start(), /ENGINE_UNAVAILABLE/);
});
