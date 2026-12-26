# Changelog

## 0.3.0

- Code-reference scanning (`--scan <path>`, `findEnvReferences()`,
  `checkEnv({ referencedKeys })`): literal env reads in JS/TS/Python/
  Ruby/Java source are checked against the template; keys the code
  reads but `.env.example` never documents are
  `undocumented-reference` errors with file and line.
  `--warn-unreferenced` flags template keys no scanned code reads.
  Text scan only — dynamic lookups are missed, nothing is executed.
- `--format github` prints GitHub Actions annotations
  (`formatGitHubAnnotations()`), annotating the env/template file or
  the source file that reads an undocumented key.
- Published benchmark corpus (`benchmark/`, 115 labeled cases) with a
  reproducible runner; README rewritten around the boot question with
  an evidence table, FAQ and honest limits; `docs/COMPARISON.md`.
- LLM config validation (`--llm`, `checkLlmConfig()`,
  `checkEnv({ llm: true })`): local, format-only checks of provider
  key presence/shape (incl. wrong-provider key shapes), model,
  base-url, temperature and max-tokens sanity. Never calls a provider
  and never prints a value.

## 0.2.0

- New `uuid` and `semver` types for comment hints (`# type: uuid`,
  `# type: semver`), `--type` overrides and `validateType()`. `uuid`
  accepts the canonical 8-4-4-4-12 hyphenated form in either case;
  `semver` follows SemVer 2.0.0 (optional pre-release/build metadata,
  no leading zeroes, no `v` prefix).
- Inference: `*_UUID` / `*_GUID` keys are uuid by name, and an example
  value shaped like a UUID or a full semantic version infers the type
  when no hint is present. `*_VERSION` is not inferred by name.

## 0.1.0

- Initial release.
- CLI + library validating `.env` against `.env.example`: missing, extra,
  empty and duplicate keys; placeholder values; secrets committed in the
  template (known credential formats, JWTs, private keys, embedded URL
  passwords, high-entropy values in secret-named keys); copied example
  secrets.
- Type checking via comment hints (`# type: url`, `# type: enum(a,b)`,
  `# optional`, `min=`/`max=`), naming conventions (`*_PORT`, `*_URL`,
  `*_ENABLED`, …) and example-value shape. Types: url, port, boolean,
  number, integer, email, enum, json, string.
- JSON output, `--strict`, `--allow-extra`, `--allow-empty`, `--optional`,
  `--ignore`, `--type` overrides. Exit codes 0/1/2.
- Reports never include values.

## [Unreleased]

### Added

- Community and package metadata: contribution and security guides, issue and pull-request templates, README badges, related-tool links, and npm-ready repository metadata.
