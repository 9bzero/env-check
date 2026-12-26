# Will this .env actually boot the app?

[![CI](https://github.com/9bzero/env-check/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/env-check/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/9bzero/env-check)](https://github.com/9bzero/env-check/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)

**Validate `.env` against `.env.example` — and against the keys your
code actually reads — before the app crashes at 3 a.m. because
`PORT=eighty` or a fresh checkout never heard of `STRIPE_SECRET_KEY`.**

- **Template as contract:** missing, extra, empty, duplicate and
  placeholder keys, plus type checks inferred from comment hints,
  naming conventions, or the example value's shape.
- **Code-aware:** `--scan src/` finds literal `process.env.X`,
  `import.meta.env.X`, `os.environ[...]` and friends, and fails when
  code reads a key the template never documents.
- **Secret-safe reports:** messages contain key names only, never
  values, so output is safe to paste into CI logs and pull requests.
  Secrets committed *in the template* are flagged for rotation.
- **Local-first:** zero dependencies, no network calls, Node ≥ 18.
  CLI with CI exit codes and GitHub Actions annotations, plus a library.

## 10-second demo

```bash
git clone https://github.com/9bzero/env-check.git
cd env-check
node src/cli.js examples/.env examples/.env.example --scan examples
# 5 errors incl. PORT=eighty and STRIPE_SECRET_KEY read in
# examples/app.js but documented nowhere. Exit code 1.
node --test        # 50 tests
npm run benchmark  # labeled corpus, see below
```

Not published to npm yet, so clone-and-run is the supported install
path; do not assume an `npx env-check` package is this project.

## Evidence, not adjectives

| Check | Published result |
| --- | ---: |
| Benchmark cases | 115 labeled `.env`/`.env.example` pairs |
| Exact issue-code matches | 115 / 115 |
| Issue-code precision / recall / F1 | 1.00 / 1.00 / 1.00 |
| Tests | 50 passing |
| Runtime dependencies | 0 |

Reproduce it: `npm run benchmark`. The corpus is synthetic and
published in [`benchmark/`](benchmark/), so treat this as regression
evidence, not proof about every real config. How it compares with
dotenv-linter, envalid and friends — including where they are stronger:
[`docs/COMPARISON.md`](docs/COMPARISON.md).

## Quick start

```bash
env-check --scan src/    # ./.env vs ./.env.example vs keys read in src/
```

Given this `.env.example`:

```dotenv
# type: url
DATABASE_URL=postgres://user:password@localhost:5432/app
PORT=3000
# type: enum(dev,staging,prod)
APP_ENV=dev
API_KEY=your-api-key-here
FEATURE_BETA_ENABLED=false
# optional
SENTRY_DSN=
```

and a `.env` with a few mistakes, you get:

```text
$ env-check
✗ [invalid-type] PORT: expected a port number (integer 1-65535) (expected port, inferred from name).
✗ [invalid-type] APP_ENV: expected one of: dev, staging, prod (expected enum, inferred from hint).
✗ [placeholder-value] API_KEY still contains a placeholder value from the template. Replace it with a real value.
✗ [invalid-type] FEATURE_BETA_ENABLED: expected a boolean (true/false, 1/0, yes/no, on/off) (expected boolean, inferred from name).
⚠ [extra-key] EXTRA_DEBUG is in .env but not in .env.example. Add it to the template (without a real secret) or remove it.
4 error(s), 1 warning(s), 6 keys checked.
```

(These exact files live in [`examples/`](examples/) — try
`node src/cli.js examples/.env examples/.env.example`.)

## What it checks

| Code | Severity | Meaning |
|---|---|---|
| `missing-key` | error | In `.env.example`, absent from `.env` |
| `empty-value` | error | Present but empty (unless `# optional` / `--allow-empty`) |
| `placeholder-value` | error | Still `your-api-key-here`, `changeme`, `<insert>`, `${KEY}`, … |
| `invalid-type` | error | Value does not match its type (see below) |
| `secret-in-example` | error | `.env.example` contains a real-looking credential (known key/token shapes, JWTs, private keys, URLs with embedded passwords, high-entropy values in secret-named keys) |
| `copied-example-secret` | error | `.env` secret is byte-identical to the template value |
| `possible-secret-in-example` | warning | Non-placeholder value in a secret-named template key |
| `extra-key` | warning | In `.env` but not documented in the template |
| `duplicate-key` | warning | Defined more than once (only the last value is used) |
| `invalid-line` / `invalid-key` / `unterminated-quote` | error | Malformed lines in either file |
| `llm-*` (with `--llm`) | error/warning | LLM provider config: key presence/format, wrong-provider key shape, model/base-url/temperature/max-tokens sanity (see below) |
| `undocumented-reference` (with `--scan`) | error | Code reads a key `.env.example` never documents |
| `unreferenced-template-key` (with `--scan --warn-unreferenced`) | warning | Template key no scanned code reads (may be dynamic or another service's) |

### LLM config (`--llm`)

`env-check --llm` (library: `checkLlmConfig(env)`, or `checkEnv({ llm: true })`)
validates LLM provider configuration **locally, by presence and format
only**. It never calls a provider, never verifies a key is live, and
never prints a value — messages carry key names and expected shapes
(`sk-ant-…`) only, so reports stay safe for CI logs.

- Known provider keys (OpenAI, Anthropic, Gemini/Google, Groq,
  OpenRouter, Hugging Face, Replicate, xAI, DeepSeek, Mistral, Cohere,
  Azure OpenAI): empty, placeholder, malformed shape, or a
  wrong-provider shape pasted into the wrong variable
  (`llm-key-wrong-provider`).
- `*_MODEL` empty/placeholder/whitespace; `*_BASE_URL` must be a URL,
  https unless localhost, with no embedded credentials;
  `*_TEMPERATURE` in [0, 2]; `*_MAX_TOKENS` a positive integer.
- A well-shaped key may still be revoked or out of quota — format is
  all this can know.

### Code references (`--scan`)

A template can be perfectly in sync with `.env` and still be wrong:
the code reads a key nobody documented, and the next fresh checkout
crashes. `--scan <path>` (repeatable, files or directories;
`node_modules`, `.git`, `dist` and friends are skipped) statically
finds literal env reads — `process.env.X`, `process.env['X']`,
`import.meta.env.X`, `Bun.env.X`, `Deno.env.get('X')`,
`os.environ['X']` / `os.getenv('X')`, Ruby `ENV['X']`, Java
`System.getenv("X")` — and reports each undocumented key with the
first file and line that reads it. Add `--warn-unreferenced` to also
flag template keys no scanned code reads.

This is a text scan, not a parser: dynamic lookups
(`process.env[name]`) are invisible to it, and comments are not
stripped, so a mention in a comment counts as a reference. Nothing is
executed. In the library: `findEnvReferences(source, { path })`, then
pass the results as `checkEnv({ referencedKeys })`.

## Types

Types are resolved in this order: **comment hint → naming convention →
example value shape**.

Comment hints in `.env.example` (above the key, or inline):

```dotenv
# type: url
DATABASE_URL=postgres://user:password@localhost:5432/app
# type: enum(dev,staging,prod)
APP_ENV=dev
# type: number min=1 max=100
WORKER_COUNT=4
# optional
SENTRY_DSN=
```

Supported types: `url`, `port` (1–65535), `boolean`
(true/false, 1/0, yes/no, on/off), `number`, `integer`, `email`,
`uuid`, `semver`, `enum(a,b,c)`, `json`, `string`.

```dotenv
# type: uuid
TENANT_ID=550e8400-e29b-41d4-a716-446655440000
# type: semver
MIN_CLIENT_VERSION=1.2.3
```

`uuid` accepts the canonical hyphenated form (8-4-4-4-12 hexadecimal,
upper or lower case; braces and the unhyphenated 32-digit form are
rejected). `semver` follows Semantic Versioning 2.0.0:
`MAJOR.MINOR.PATCH` with optional `-prerelease` and `+build` metadata,
no leading zeroes and no `v` prefix (`v1.2.3` and `1.2` are rejected).

Naming conventions recognised without any hint: `*_PORT` → port,
`*_URL` / `*_URI` / `*_DSN` → url, `IS_*` / `HAS_*` / `ENABLE_*` /
`*_ENABLED` / `DEBUG` → boolean, `MAX_*` / `*_COUNT` / `*_LIMIT` /
`*_TIMEOUT` → integer, `*_MS` / `*_SECONDS` / `*_RATE` → number,
`*_EMAIL` → email, `*_UUID` / `*_GUID` → uuid. Otherwise the example
value's shape is used (`true` → boolean, `42` → integer,
`https://…` → url, a hyphenated UUID → uuid, `1.2.3` → semver, …).
`*_VERSION` is deliberately not a naming rule — `API_VERSION=v2` is too
common — so a version is only inferred when the example value itself is
a full semantic version.

## CLI

```text
env-check [--env <path>] [--example <path>] [options]
env-check <env-path> <example-path> [options]

  --scan <path>       scan source for env reads, flag undocumented keys
  --warn-unreferenced with --scan, warn about template keys no code reads
  --format <fmt>      text (default), json, or github (Actions annotations)
  --json              print the full result as JSON
  --strict            warnings also fail
  --allow-extra       do not warn about undocumented keys
  --allow-empty <k>   key may be present but empty (repeatable, comma list ok)
  --optional <k>      key may be missing or empty
  --ignore <k>        skip a key entirely
  --type <k>=<type>   force a type, e.g. --type MODE=enum(a,b)
  --quiet             print nothing on success
```

Exit codes: **0** ok · **1** issues found · **2** usage or file error.

In CI, a typical step is just:

```yaml
- run: node env-check/src/cli.js --env .env.ci --scan src/ --strict --format github
```

## Library

```js
import { checkEnv, parseEnv } from 'env-check';

const result = checkEnv({
  example: exampleText,   // string, plain object, or parseEnv() result
  env: envText,
  strict: true,
  allowEmpty: ['SENTRY_DSN'],
  types: { MODE: 'enum(dev,prod)' },
});
if (!result.ok) {
  for (const issue of result.issues) console.error(issue.code, issue.key, issue.message);
}
```

`parseEnv`, `parseHints`, `inferType`, `validateType`, `isPlaceholder`,
`secretReason`, `findEnvReferences`, `formatReport`,
`formatGitHubAnnotations` and `exitCodeFor` are also exported, with
TypeScript declarations included.

## FAQ

**Does a clean run mean the app will boot?** No. It means `.env`
matches the documented contract, types look right, and scanned code
reads nothing undocumented. A well-shaped key can still be revoked,
and a database URL can still point at a dead host.

**Does it print or upload my values?** Neither. Reports carry key
names and expected shapes only, and nothing leaves the machine.

**Why not just use envalid / Zod at startup?** Runtime schema
validation is stronger inside the app and worth having. This runs
*before* deploy, in CI, without starting the app, and checks the two
things a runtime schema cannot see: secrets committed in the template
and code reading keys the template never documented.

**What if it flags a dummy value in `.env.example`?** Make the dummy
obviously fake (`your-key-here`) and the warning goes away. If it was
ever a real credential, rotate it — deleting the line is not enough.

## Honest limits

- Parsing follows dotenv conventions (`export` prefix, quotes, inline
  comments, multi-line double-quoted values, last duplicate wins) but
  **variable expansion is not performed** — `${OTHER}` in a value is
  flagged as an unexpanded placeholder, which is usually the bug anyway.
- Secret detection is heuristic: it catches known credential formats and
  high-entropy values in secret-named keys, but it is not a replacement
  for a dedicated secret scanner in CI.
- `--scan` is a literal text scan: dynamic lookups are missed and
  comments count as references. It narrows the undocumented-key gap;
  it does not close it.
- Type inference can be wrong for unusual names (`*_URL` that is really
  a path). Pin those with a `# type:` hint or `--type`.
- A key whose example value is empty is still required to be filled in;
  mark it `# optional` if it may stay empty.

## Development

```bash
node --test
npm run benchmark
```

## License

MIT

## Related tools

Part of a small local-first toolkit for Arabic AI workflows:

- [arabic-prompt-check](https://github.com/9bzero/arabic-prompt-check) — lint Arabic prompts before they reach a model.
- [ai-output-validator](https://github.com/9bzero/ai-output-validator) — validate structured model output and flag leaks.
- [rag-eval-lite](https://github.com/9bzero/rag-eval-lite) — measure retrieval quality locally.
- [rtl-check](https://github.com/9bzero/rtl-check) — catch Arabic/BiDi and RTL CSS problems.
- [env-check](https://github.com/9bzero/env-check) — validate environment and LLM configuration safely.
