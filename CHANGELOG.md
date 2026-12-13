# Changelog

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
