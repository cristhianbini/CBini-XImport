import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderTotal } from '../src/pricing.js';
test('total = quantidade × preço', () => assert.equal(orderTotal(2, 19.9), 39.8));
test('cupom CBINI10 aplica 10%', () => assert.equal(orderTotal(10, 10, 'cbini10'), 90));
test('entradas inválidas nunca geram total negativo', () => { assert.equal(orderTotal(-3, 5), 0); assert.equal(orderTotal('x', 5), 0); });
