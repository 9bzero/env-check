# env-check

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
`enum(a,b,c)`, `json`, `string`.

Naming conventions recognised without any hint: `*_PORT` → port,
`*_URL` / `*_URI` / `*_DSN` → url, `IS_*` / `HAS_*` / `ENABLE_*` /
`*_ENABLED` / `DEBUG` → boolean, `MAX_*` / `*_COUNT` / `*_LIMIT` /
`*_TIMEOUT` → integer, `*_MS` / `*_SECONDS` / `*_RATE` → number,
`*_EMAIL` → email. Otherwise the example value's shape is used
(`true` → boolean, `42` → integer, `https://…` → url, …).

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
