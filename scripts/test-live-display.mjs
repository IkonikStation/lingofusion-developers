import test from 'node:test';
import assert from 'node:assert/strict';
import { liveTranslateCost } from '../src/data/liveTranslatePricing.ts';

test('Live Translate shows zero, sub-cent usage, and only completed cents', () => {
  for (const [cost, display] of [
    [0, '$0.00'], [0.0005, '<$0.01'], [0.009999, '<$0.01'],
    [0.01, '$0.01'], [0.019999, '$0.01'], [0.02, '$0.02'],
    [0.29, '$0.29'], [1.236, '$1.23'],
  ]) assert.equal(liveTranslateCost(cost), display);
});
