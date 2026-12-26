// Reproducible benchmark: runs the published labeled corpus in
// cases.json through checkEnv() and reports exact-match rate plus
// issue-code precision/recall. Synthetic corpus — regression evidence,
// not a claim about every real .env file. `node benchmark/run.mjs
// --write` refreshes results.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { checkEnv } from '../src/index.js';

const corpus = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));

export function runBenchmark() {
  let tp = 0, fp = 0, fn = 0, exact = 0;
  const failures = [];
  for (const c of corpus.cases) {
    const result = checkEnv({
      example: c.example, env: c.env,
      llm: Boolean(c.llm),
      referencedKeys: c.referencedKeys ?? [],
      warnUnreferenced: Boolean(c.warnUnreferenced),
    });
    const predicted = result.issues.map((i) => i.code).sort();
    const expected = [...c.expectedCodes].sort();
    if (JSON.stringify(predicted) === JSON.stringify(expected)) exact++;
    else failures.push({ id: c.id, expected, predicted });
    const pool = [...predicted];
    for (const code of expected) {
      const at = pool.indexOf(code);
      if (at === -1) fn++;
      else { tp++; pool.splice(at, 1); }
    }
    fp += pool.length;
  }
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  return {
    cases: corpus.cases.length,
    exactMatches: exact,
    truePositives: tp, falsePositives: fp, falseNegatives: fn,
    precision: Math.round(precision * 1000) / 1000,
    recall: Math.round(recall * 1000) / 1000,
    f1: Math.round((2 * precision * recall / (precision + recall || 1)) * 1000) / 1000,
    failures,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const runs = [];
  let metrics;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    metrics = runBenchmark();
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  const medianMs = runs[2];
  const { failures, ...summary } = metrics;
  console.log(JSON.stringify({
    ...summary,
    medianMsPerCorpus: Math.round(medianMs * 10) / 10,
    medianMsPerCase: Math.round((medianMs / metrics.cases) * 1000) / 1000,
    failures,
  }, null, 2));
  if (process.argv.includes('--write')) {
    writeFileSync(new URL('./results.json', import.meta.url),
      JSON.stringify(summary, null, 2) + '\n');
  }
  if (failures.length > 0) process.exit(1);
}
