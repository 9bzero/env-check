import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runBenchmark } from '../benchmark/run.mjs';

test('published benchmark corpus reproduces results.json exactly', () => {
  const published = JSON.parse(
    readFileSync(new URL('../benchmark/results.json', import.meta.url), 'utf8'));
  const { failures, ...metrics } = runBenchmark();
  assert.deepEqual(failures, []);
  assert.deepEqual(metrics, published);
});
