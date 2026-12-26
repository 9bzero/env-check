# Benchmark

A small, synthetic, reproducible corpus — regression evidence, not a
claim about every real `.env` file.

## Corpus

115 labeled cases in `cases.json`: valid pairs across every supported
type, missing/extra/empty keys, placeholders, invalid types,
duplicates, malformed lines, secrets committed in the template
(fake values), LLM-config cases, and code-reference cases
(documented vs undocumented keys). Each case lists the exact issue
codes expected.

## Run

```bash
npm run benchmark            # prints metrics + median timing
node benchmark/run.mjs --write   # refresh results.json
```

## Current snapshot

| Metric | Result |
| --- | ---: |
| Cases | 115 |
| Exact matches | 115 |
| True / false positives | 99 / 0 |
| False negatives | 0 |
| Precision / recall / F1 | 1.00 / 1.00 / 1.00 |

Timing is reported per run (median of five) instead of baked in.
The corpus is published and therefore easy to overfit; a stronger
benchmark needs independently collected real-world configs with
labels reviewed by someone who did not write the rules. Cases that
break it are the most useful contribution — open an issue with the
smallest redacted pair.
