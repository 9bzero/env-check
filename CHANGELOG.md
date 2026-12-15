# Changelog

## Unreleased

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
