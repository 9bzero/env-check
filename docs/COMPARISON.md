# How env-check compares

Honest positioning against the established tools in this space.
Feature claims below are about each tool's documented scope, not a
benchmark of competitors.

| | env-check | dotenv-linter | envalid / Zod schema | dotenv-safe |
| --- | --- | --- | --- | --- |
| Runs | CI / pre-deploy, no app start | CI / pre-commit | App startup, in-process | App startup |
| `.env` vs `.env.example` diff | Yes | Yes (`diff`) | No | Presence only |
| Type checks | Hints + name/example inference | Schema file support | Full typed schema, custom validators | No |
| Secrets in the template | Flagged (formats + entropy) | No | No | No |
| Code reads undocumented key | Flagged (`--scan`) | No | No (schema is the doc) | No |
| Values in reports | Never | Line-level lint output | Error messages you write | Names only |
| Formatting lint / autofix | No | Yes — its strength | No | No |
| Runtime guarantee | No | No | Yes — its strength | Partial |
| Dependencies | 0 | Single Rust binary | npm packages | npm packages |

Where the others are stronger, plainly: dotenv-linter is a mature
Rust linter with formatting rules and autofix this tool does not
attempt. envalid/Zod validate inside the running app with real types
and defaults — if you have that, keep it; env-check complements it by
catching template secrets and undocumented reads before deploy.
dotenv-safe is the minimal presence check many projects already have.

env-check's niche is the pre-deploy contract check: template, types,
template secrets, LLM config shape, and code references, in one
zero-dependency pass whose output is safe to paste anywhere.
