# env-check

[![CI](https://github.com/9bzero/env-check/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/env-check/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/9bzero/env-check)](https://github.com/9bzero/env-check/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Validate your `.env` against `.env.example` — before the app crashes at
3 a.m. because `PORT=eighty`.

Zero dependencies, Node ≥ 18. Works as a CLI (CI-friendly exit codes and
JSON output) and as a library. **Reports contain key names only, never
values**, so they are safe to paste into CI logs and pull requests.

## Quick start

```bash
npx env-check            # checks ./.env against ./.env.example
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
- run: npx env-check --env .env.ci --strict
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
`secretReason`, `formatReport` and `exitCodeFor` are also exported, with
TypeScript declarations included.

## Notes & limits

- Parsing follows dotenv conventions (`export` prefix, quotes, inline
  comments, multi-line double-quoted values, last duplicate wins) but
  **variable expansion is not performed** — `${OTHER}` in a value is
  flagged as an unexpanded placeholder, which is usually the bug anyway.
- Secret detection is heuristic: it catches known credential formats and
  high-entropy values in secret-named keys, but it is not a replacement
  for a dedicated secret scanner in CI.
- A key whose example value is empty is still required to be filled in;
  mark it `# optional` if it may stay empty.

## Development

```bash
node --test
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
