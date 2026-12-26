// env-check — validate a .env file against its .env.example template.
// Zero dependencies. Values are never included in issue messages, so a
// report is safe to paste into CI logs and pull requests.

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Parse dotenv-style text.
 *
 * Supports `export KEY=value`, single/double quotes, inline comments on
 * unquoted values, multi-line double-quoted values, CRLF and a BOM.
 * Variable expansion (`${OTHER}`) is intentionally NOT performed: this
 * tool checks what is written, not what a runtime would resolve.
 *
 * @param {string} text
 * @returns {{entries: object[], values: Record<string,string>,
 *   duplicates: {key:string, lines:number[]}[],
 *   errors: {line:number, code:string, message:string}[]}}
 *   `values` uses last-occurrence-wins, matching dotenv.
 */
export function parseEnv(text) {
  if (typeof text !== 'string') throw new TypeError('parseEnv expects a string');
  const src = text.replace(/^\uFEFF/, '');
  const lines = src.split(/\r\n|\n|\r/);
  const entries = [];
  const errors = [];
  let pendingComments = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    let raw = lines[i];
    const trimmed = raw.trim();

    if (trimmed === '') { pendingComments = []; continue; }
    if (trimmed.startsWith('#')) { pendingComments.push(trimmed.replace(/^#\s?/, '')); continue; }

    const m = raw.match(/^\s*(export\s+)?([^\s=#]+)\s*=\s?(.*)$/);
    if (!m) {
      // Never echo the line: it may contain a secret.
      errors.push({ line: lineNo, code: 'invalid-line', message: `Line ${lineNo} is not a KEY=value assignment or comment.` });
      pendingComments = [];
      continue;
    }
    const [, exportPrefix, key, restRaw] = m;
    let rest = restRaw;

    if (!KEY_RE.test(key)) {
      errors.push({ line: lineNo, code: 'invalid-key', message: `Line ${lineNo}: "${key}" is not a valid environment variable name (letters, digits, underscore; must not start with a digit).` });
      pendingComments = [];
      continue;
    }

    // Multi-line double-quoted value: keep consuming lines until the
    // closing unescaped quote appears.
    if (rest.startsWith('"') && !hasClosingQuote(rest, '"')) {
      while (i + 1 < lines.length) {
        i++;
        rest += '\n' + lines[i];
        if (hasClosingQuote(rest, '"')) break;
      }
      if (!hasClosingQuote(rest, '"')) {
        errors.push({ line: lineNo, code: 'unterminated-quote', message: `Line ${lineNo}: value for ${key} has an unterminated double quote.` });
      }
    }

    const { value, quoted, comment, junk } = parseValue(rest);
    if (junk) {
      errors.push({ line: lineNo, code: 'trailing-junk', message: `Line ${lineNo}: unexpected characters after the quoted value of ${key}.` });
    }
    entries.push({
      key,
      value,
      line: lineNo,
      quoted,
      exported: Boolean(exportPrefix),
      comment: comment || '',
      precedingComments: pendingComments,
    });
    pendingComments = [];
  }

  const values = {};
  const linesByKey = new Map();
  for (const e of entries) {
    values[e.key] = e.value; // last wins, like dotenv
    if (!linesByKey.has(e.key)) linesByKey.set(e.key, []);
    linesByKey.get(e.key).push(e.line);
  }
  const duplicates = [...linesByKey.entries()]
    .filter(([, ls]) => ls.length > 1)
    .map(([key, ls]) => ({ key, lines: ls }));

  return { entries, values, duplicates, errors };
}

function hasClosingQuote(s, q) {
  for (let i = 1; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === q) return true;
  }
  return false;
}

function parseValue(rest) {
  const s = rest.trimStart();
  if (s.startsWith('"') || s.startsWith("'")) {
    const q = s[0];
    let i = 1;
    let out = '';
    let closed = false;
    for (; i < s.length; i++) {
      const c = s[i];
      if (q === '"' && c === '\\' && i + 1 < s.length) {
        const n = s[++i];
        out += n === 'n' ? '\n' : n === 'r' ? '\r' : n === 't' ? '\t' : n;
        continue;
      }
      if (c === q) { closed = true; i++; break; }
      out += c;
    }
    const tail = s.slice(i).trim();
    let comment = '';
    let junk = false;
    if (tail.startsWith('#')) comment = tail.replace(/^#\s?/, '');
    else if (tail !== '') junk = true;
    if (!closed && q === "'") junk = true;
    return { value: out, quoted: q === '"' ? 'double' : 'single', comment, junk };
  }
  // Unquoted: an inline comment starts at whitespace + '#'. A '#' glued
  // to the value (e.g. a colour or fragment) is part of the value.
  const hash = s.search(/\s#/);
  if (hash !== -1) {
    return {
      value: s.slice(0, hash).trimEnd(),
      quoted: null,
      comment: s.slice(hash).replace(/^\s+#\s?/, ''),
      junk: false,
    };
  }
  return { value: s.trimEnd(), quoted: null, comment: '', junk: false };
}

/**
 * Read env-check hints from comment text (the comments above a key in
 * .env.example, plus its inline comment).
 *
 *   # type: url
 *   # @type port
 *   # type: enum(dev,staging,prod)
 *   # type: uuid
 *   # type: semver
 *   # type: number min=1 max=100
 *   # optional
 *   # required=false
 */
export function parseHints(comments) {
  const text = (Array.isArray(comments) ? comments.join('\n') : String(comments ?? ''));
  const hints = {};
  const typeMatch = text.match(/(?:@type\s+|type\s*[:=]\s*)([A-Za-z]+(?:\([^)]*\))?)/);
  if (typeMatch) {
    const raw = typeMatch[1];
    const enumMatch = raw.match(/^enum\(([^)]*)\)$/i);
    if (enumMatch) {
      hints.type = 'enum';
      hints.enumValues = enumMatch[1].split(/[|,]/).map((v) => v.trim()).filter(Boolean);
    } else {
      hints.type = normalizeType(raw);
    }
  }
  const min = text.match(/\bmin\s*=\s*(-?[\d.]+)/);
  const max = text.match(/\bmax\s*=\s*(-?[\d.]+)/);
  if (min) hints.min = Number(min[1]);
  if (max) hints.max = Number(max[1]);
  if (/\boptional\b/i.test(text) || /required\s*=\s*false/i.test(text)) hints.optional = true;
  if (/required\s*=\s*true/i.test(text)) hints.optional = false;
  return hints;
}

function normalizeType(t) {
  const map = { bool: 'boolean', int: 'integer', uri: 'url', str: 'string', guid: 'uuid' };
  const lower = String(t).toLowerCase();
  return map[lower] ?? lower;
}

const BOOLEAN_VALUES = new Set(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']);

// Canonical hyphenated UUID (8-4-4-4-12 hex, either case). Version and
// variant nibbles are not enforced, so the nil UUID and UUIDs from any
// version pass — this checks shape, not provenance.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Semantic Versioning 2.0.0 (semver.org): MAJOR.MINOR.PATCH with optional
// pre-release and build metadata. No leading zeroes in numeric parts, and
// no "v" prefix — that is a tag convention, not part of the version.
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

/**
 * Infer the expected type of a key: explicit comment hint first, then
 * naming conventions, then the shape of the example value.
 * @returns {{type: string|null, source: 'hint'|'name'|'example'|null, enumValues?: string[]}}
 */
export function inferType(key, exampleValue = '', hints = {}) {
  if (hints.type) return { type: hints.type, source: 'hint', enumValues: hints.enumValues };
  const k = key.toUpperCase();
  if (/(^|_)PORT$/.test(k)) return { type: 'port', source: 'name' };
  if (/(_URL|_URI|_DSN)$/.test(k) || k === 'DATABASE_URL') return { type: 'url', source: 'name' };
  if (/^(IS|HAS|ENABLE|DISABLE|USE|ALLOW)_/.test(k) || /_(ENABLED|DISABLED)$/.test(k) || k === 'DEBUG') {
    return { type: 'boolean', source: 'name' };
  }
  if (/_(COUNT|SIZE|LIMIT|TIMEOUT|RETRIES|WORKERS|CONNECTIONS)$/.test(k) || /^(MAX|MIN)_/.test(k)) {
    return { type: 'integer', source: 'name' };
  }
  if (/_(MS|SECONDS|MINUTES|HOURS|DAYS|RATIO|RATE|PERCENT)$/.test(k)) return { type: 'number', source: 'name' };
  if (/_EMAIL$/.test(k) || k === 'EMAIL') return { type: 'email', source: 'name' };
  if (/(^|_)(UUID|GUID)$/.test(k)) return { type: 'uuid', source: 'name' };
  // No *_VERSION name rule: API_VERSION=v2 and friends are common, so a
  // version is only inferred from an example value that is a full SemVer.

  const v = String(exampleValue).trim();
  if (v && !isPlaceholder(v)) {
    if (UUID_RE.test(v)) return { type: 'uuid', source: 'example' };
    if (SEMVER_RE.test(v)) return { type: 'semver', source: 'example' };
    if (BOOLEAN_VALUES.has(v.toLowerCase()) && /^(true|false)$/i.test(v)) return { type: 'boolean', source: 'example' };
    if (/^-?\d+$/.test(v)) return { type: 'integer', source: 'example' };
    if (/^-?\d+\.\d+$/.test(v)) return { type: 'number', source: 'example' };
    if (/^https?:\/\/\S+$/.test(v)) return { type: 'url', source: 'example' };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { type: 'email', source: 'example' };
  }
  return { type: null, source: null };
}

/** Validate one value against a type. Returns null if valid, else a reason. */
export function validateType(type, value, hints = {}) {
  const v = String(value).trim();
  switch (normalizeType(type)) {
    case 'string':
      return null;
    case 'boolean':
      return BOOLEAN_VALUES.has(v.toLowerCase())
        ? null
        : 'expected a boolean (true/false, 1/0, yes/no, on/off)';
    case 'port': {
      if (!/^\d+$/.test(v)) return 'expected a port number (integer 1-65535)';
      const n = Number(v);
      return n >= 1 && n <= 65535 ? null : 'port is out of range (1-65535)';
    }
    case 'integer': {
      if (!/^-?\d+$/.test(v)) return 'expected an integer';
      return rangeCheck(Number(v), hints);
    }
    case 'number': {
      if (!/^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v)) return 'expected a number';
      return rangeCheck(Number(v), hints);
    }
    case 'url': {
      let u;
      try { u = new URL(v); } catch { return 'expected a valid URL with a scheme, e.g. https://example.org'; }
      if (!u.protocol) return 'URL is missing a scheme';
      // "localhost:3000" parses as scheme "localhost:" — almost always a
      // missing https://, so require a host except for file-like schemes.
      if (!u.host && !/^(sqlite|file):$/.test(u.protocol)) {
        return 'expected a valid URL with a scheme and host, e.g. https://example.org';
      }
      return null;
    }
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'expected an email address';
    case 'enum': {
      const allowed = hints.enumValues ?? [];
      return allowed.includes(v) ? null : `expected one of: ${allowed.join(', ')}`;
    }
    case 'uuid':
      return UUID_RE.test(v)
        ? null
        : 'expected a UUID (8-4-4-4-12 hexadecimal, e.g. 550e8400-e29b-41d4-a716-446655440000)';
    case 'semver':
      return SEMVER_RE.test(v)
        ? null
        : 'expected a semantic version (MAJOR.MINOR.PATCH, e.g. 1.2.3, optionally -prerelease and +build; no "v" prefix)';
    case 'json': {
      try { JSON.parse(v); return null; } catch { return 'expected valid JSON'; }
    }
    default:
      return null; // unknown hint types are ignored, not failed
  }
}

function rangeCheck(n, hints) {
  if (hints.min !== undefined && n < hints.min) return `must be at least ${hints.min}`;
  if (hints.max !== undefined && n > hints.max) return `must be at most ${hints.max}`;
  return null;
}

const PLACEHOLDER_EXACT = new Set([
  'changeme', 'change-me', 'change_me', 'todo', 'tbd', 'placeholder',
  'your-key-here', 'your-api-key', 'your-api-key-here', 'api-key-here',
  'secret-here', 'password', 'password123', 'secret', 'example',
  'dummy', 'sample', 'fake', 'redacted', 'xxx', 'xxxx', 'xxxxx',
  '...', 'insert-here',
  'replace-me', 'replaceme', 'enter-here', 'fill-me-in', 'your-secret',
  'your-token', 'your-password', 'your-key', 'test-key', 'sk-xxxx',
]);

/** True when a value is an obvious template placeholder, not a real value. */
export function isPlaceholder(value) {
  const v = String(value ?? '').trim();
  if (v === '') return false; // empty is its own issue, not a placeholder
  const lower = v.toLowerCase();
  if (PLACEHOLDER_EXACT.has(lower)) return true;
  if (/^<[^>]+>$/.test(v)) return true;               // <your-key>
  if (/^\[[^\]]+\]$/.test(v)) return true;            // [your-key]
  if (/^\{\{.*\}\}$/.test(v)) return true;            // {{KEY}}
  if (/^\$\{[^}]+\}$/.test(v)) return true;           // ${KEY} left unexpanded
  if (/^x{3,}$/i.test(v) || /^\*{3,}$/.test(v)) return true;
  if (/^(your|insert|enter|replace)[-_ ]/i.test(v)) return true;
  if (/[-_ ]here$/i.test(v) && /(key|secret|token|password|value)/i.test(v)) return true;
  if (/(example\.com|your-domain|yourdomain|domain\.com)/i.test(v) && /:\/\//.test(v)) return true;
  if (/^sk-(x+|\.+)$/i.test(v)) return true;
  return false;
}

const SECRET_PATTERNS = [
  [/sk-ant-[A-Za-z0-9_-]{16,}/, 'an Anthropic-style API key'],
  [/sk-(live|proj)-[A-Za-z0-9_-]{12,}/, 'a live secret key'],
  [/\bsk-[A-Za-z0-9_-]{20,}\b/, 'an OpenAI-style API key'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/, 'a GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/, 'a GitHub fine-grained token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS access key id'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, 'a Slack token'],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/, 'a Google API key'],
  [/\bglpat-[A-Za-z0-9_-]{16,}\b/, 'a GitLab token'],
  [/\bnpm_[A-Za-z0-9]{20,}\b/, 'an npm token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/, 'a JWT'],
];

const SECRET_KEY_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|API_?KEY|ACCESS_?KEY|AUTH|CREDENTIAL|SIGNING|ENCRYPTION)/i;

export function isSecretKey(key) {
  return SECRET_KEY_RE.test(key);
}

function shannonEntropy(s) {
  const freq = new Map();
  for (const c of s) freq.set(c, (freq.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/**
 * Does this value look like a real secret (as opposed to a placeholder)?
 * Returns a human-readable reason, or null. The value itself is never
 * included in the reason.
 */
export function secretReason(key, value) {
  const v = String(value ?? '').trim();
  if (!v || isPlaceholder(v)) return null;
  for (const [re, label] of SECRET_PATTERNS) {
    if (re.test(v)) return label;
  }
  const urlPassword = v.match(/:\/\/[^:\s/@]+:([^@\s/]+)@/);
  let urlPw = urlPassword?.[1] ?? '';
  try { urlPw = decodeURIComponent(urlPw); } catch { /* keep raw */ }
  if (urlPassword && !isPlaceholder(urlPw)) {
    return 'a URL with an embedded password';
  }
  if (isSecretKey(key)) {
    if (/^[0-9a-f]{32,}$/i.test(v)) return 'a long hex string in a secret-named key';
    if (/^[A-Za-z0-9+/=_-]{24,}$/.test(v) && shannonEntropy(v) > 3.5 && /[a-z]/.test(v) && /[A-Z0-9]/.test(v)) {
      return 'a high-entropy value in a secret-named key';
    }
  }
  return null;
}

function toParsed(input, label) {
  if (typeof input === 'string') return parseEnv(input);
  if (input && typeof input === 'object') {
    if (Array.isArray(input.entries)) return input; // already parsed
    const entries = Object.entries(input).map(([key, value], idx) => ({
      key, value: String(value ?? ''), line: idx + 1, quoted: null,
      exported: false, comment: '', precedingComments: [],
    }));
    return { entries, values: Object.fromEntries(entries.map((e) => [e.key, e.value])), duplicates: [], errors: [] };
  }
  throw new TypeError(`${label} must be env text, a plain object, or a parseEnv() result`);
}

/**
 * Validate env contents against an example template.
 *
 * @param {object} opts
 * @param {string|object} opts.example  .env.example text (or object/parsed)
 * @param {string|object} opts.env      .env text (or object/parsed)
 * @param {boolean} [opts.strict]       warnings also make the result not-ok
 * @param {boolean} [opts.allowExtra]   do not warn about keys not in the example
 * @param {string[]} [opts.allowEmpty]  keys allowed to be present but empty
 * @param {string[]} [opts.optional]    keys allowed to be missing or empty
 * @param {string[]} [opts.ignore]      keys excluded from all checks
 * @param {Record<string,string>} [opts.types] per-key type overrides
 */
export function checkEnv(opts = {}) {
  const example = toParsed(opts.example ?? opts.exampleText ?? '', 'example');
  const env = toParsed(opts.env ?? opts.envText ?? '', 'env');
  const strict = Boolean(opts.strict);
  const allowEmpty = new Set(opts.allowEmpty ?? []);
  const optionalKeys = new Set(opts.optional ?? []);
  const ignore = new Set(opts.ignore ?? []);
  const typeOverrides = opts.types ?? {};

  const issues = [];
  const add = (severity, code, key, message, extra = {}) =>
    issues.push({ severity, code, ...(key ? { key } : {}), message, ...extra });

  // Template-side problems first: a broken example misleads everyone.
  for (const e of example.errors) add('error', e.code, null, `.env.example: ${e.message}`, { line: e.line, source: 'example' });
  for (const d of example.duplicates) {
    if (ignore.has(d.key)) continue;
    add('warning', 'duplicate-key', d.key, `${d.key} is defined ${d.lines.length} times in .env.example (lines ${d.lines.join(', ')}).`, { source: 'example' });
  }

  // First occurrence in the example defines the contract for a key.
  const contract = new Map();
  for (const entry of example.entries) {
    if (!contract.has(entry.key)) contract.set(entry.key, entry);
  }

  for (const [key, entry] of contract) {
    if (ignore.has(key)) continue;
    const reason = secretReason(key, entry.value);
    if (reason) {
      add('error', 'secret-in-example', key,
        `${key} in .env.example looks like ${reason}. Replace it with a placeholder and rotate the real credential if it was ever committed.`,
        { line: entry.line, source: 'example' });
    } else if (isSecretKey(key) && entry.value.trim() !== '' && !isPlaceholder(entry.value) && entry.value.trim().length >= 8) {
      add('warning', 'possible-secret-in-example', key,
        `${key} in .env.example has a non-placeholder value in a secret-named key. If it is real, rotate it; if it is a dummy, make it obviously fake (e.g. "your-key-here").`,
        { line: entry.line, source: 'example' });
    }
  }

  for (const e of env.errors) add('error', e.code, null, `.env: ${e.message}`, { line: e.line, source: 'env' });
  for (const d of env.duplicates) {
    if (ignore.has(d.key)) continue;
    add('warning', 'duplicate-key', d.key,
      `${d.key} is defined ${d.lines.length} times in .env (lines ${d.lines.join(', ')}); only the last value is used.`,
      { source: 'env' });
  }

  const missing = [];
  const empty = [];
  for (const [key, entry] of contract) {
    if (ignore.has(key)) continue;
    const hints = parseHints([...(entry.precedingComments ?? []), entry.comment ?? '']);
    const optional = optionalKeys.has(key) || hints.optional === true;
    const present = Object.prototype.hasOwnProperty.call(env.values, key);
    const value = present ? env.values[key] : undefined;

    if (!present) {
      if (!optional) {
        missing.push(key);
        add('error', 'missing-key', key, `${key} is in .env.example but missing from .env.`);
      }
      continue;
    }
    if (value.trim() === '') {
      if (!optional && !allowEmpty.has(key)) {
        empty.push(key);
        add('error', 'empty-value', key, `${key} is present in .env but empty. Fill it in, mark it "# optional" in .env.example, or allow it with --allow-empty.`);
      }
      continue;
    }
    if (isPlaceholder(value)) {
      add('error', 'placeholder-value', key, `${key} still contains a placeholder value from the template. Replace it with a real value.`);
      continue;
    }
    if (value === entry.value && isSecretKey(key) && entry.value.trim() !== '') {
      add('error', 'copied-example-secret', key, `${key} has exactly the value from .env.example. Use a real, unique secret.`);
      continue;
    }
    const inferred = typeOverrides[key]
      ? { type: normalizeType(typeOverrides[key]), source: 'override', enumValues: hints.enumValues }
      : inferType(key, entry.value, hints);
    if (inferred.type) {
      const problem = validateType(inferred.type, value, { ...hints, enumValues: inferred.enumValues ?? hints.enumValues });
      if (problem) {
        add('error', 'invalid-type', key, `${key}: ${problem} (expected ${inferred.type}, inferred from ${inferred.source}).`);
      }
    }
  }

  const extra = [];
  if (!opts.allowExtra) {
    for (const key of Object.keys(env.values)) {
      if (ignore.has(key) || contract.has(key)) continue;
      extra.push(key);
      add('warning', 'extra-key', key, `${key} is in .env but not in .env.example. Add it to the template (without a real secret) or remove it.`);
    }
  } else {
    for (const key of Object.keys(env.values)) {
      if (!ignore.has(key) && !contract.has(key)) extra.push(key);
    }
  }

  // Code references (--scan / opts.referencedKeys): a key the code reads
  // but the template never documents is how deploys break on a fresh
  // machine, and it is invisible to a template-only check.
  const references = normalizeReferences(opts.referencedKeys ?? opts.references);
  const referencedKeys = [...new Set(references.map((r) => r.key))].sort();
  for (const key of referencedKeys) {
    if (ignore.has(key) || contract.has(key)) continue;
    const first = references.find((r) => r.key === key);
    const where = first?.path ? ` (first seen in ${first.path}${first.line ? `:${first.line}` : ''})` : '';
    add('error', 'undocumented-reference', key,
      `${key} is read in code${where} but is not in .env.example. Document it in the template (placeholder value, never a real secret) so a fresh checkout knows to set it.`,
      { ...(first?.path ? { path: first.path } : {}), ...(first?.line ? { line: first.line } : {}), source: 'code' });
  }
  if (opts.warnUnreferenced && referencedKeys.length > 0) {
    for (const key of contract.keys()) {
      if (ignore.has(key) || referencedKeys.includes(key)) continue;
      add('warning', 'unreferenced-template-key', key,
        `${key} is in .env.example but no scanned code reads it. It may be read dynamically, by another service, or be dead config — check before deleting.`,
        { source: 'example' });
    }
  }

  let llm = null;
  if (opts.llm) {
    llm = checkLlmConfig(env);
    for (const issue of llm.issues) {
      if (!ignore.has(issue.key)) issues.push({ ...issue, source: 'env' });
    }
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  return {
    ok: errors === 0 && (!strict || warnings === 0),
    strict,
    issues,
    missing,
    referenced: referencedKeys,
    undocumented: referencedKeys.filter((k) => !ignore.has(k) && !contract.has(k)),
    ...(llm ? { llm: { providers: llm.providers } } : {}),
    extra,
    empty,
    summary: {
      errors,
      warnings,
      checked: [...contract.keys()].filter((k) => !ignore.has(k)).length,
      exampleKeys: contract.size,
      envKeys: Object.keys(env.values).length,
      referencedKeys: referencedKeys.length,
    },
  };
}

/** Exit code for a checkEnv result: 0 ok, 1 issues found. (2 = usage/IO, CLI only.) */
export function exitCodeFor(result) {
  return result.ok ? 0 : 1;
}

/** Human-readable report. Contains key names only, never values. */
export function formatReport(result, { color = false } = {}) {
  const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const lines = [];
  for (const issue of result.issues) {
    const icon = issue.severity === 'error' ? paint(31, '✗') : paint(33, '⚠');
    lines.push(`${icon} [${issue.code}] ${issue.message}`);
  }
  const { errors, warnings, checked } = result.summary;
  if (result.ok && issues0(result)) {
    lines.push(`${paint(32, '✓')} .env matches .env.example (${checked} keys checked).`);
  } else {
    lines.push(`${errors} error(s), ${warnings} warning(s), ${checked} keys checked.`);
    if (result.ok) lines.push('Warnings do not fail the check unless --strict is used.');
  }
  return lines.join('\n');
}

function issues0(result) {
  return result.issues.length === 0;
}

// ---------------------------------------------------------- LLM config
//
// Local, format-only validation of LLM provider configuration. Nothing
// here calls a provider, verifies a key is live, or prints a value:
// messages carry key names and expected shapes only, so reports stay
// safe for CI logs. A passing key is merely *shaped* like that
// provider's keys — it may still be revoked, out of quota, or fake.

const LLM_PROVIDERS = [
  { id: 'openai', label: 'OpenAI', keys: ['OPENAI_API_KEY'],
    shape: /^sk-(proj-)?(?!ant-|or-)[A-Za-z0-9_-]{20,}$/, shapeLabel: 'sk-… / sk-proj-…' },
  { id: 'anthropic', label: 'Anthropic', keys: ['ANTHROPIC_API_KEY'],
    shape: /^sk-ant-[A-Za-z0-9_-]{20,}$/, shapeLabel: 'sk-ant-…' },
  { id: 'google', label: 'Google AI / Gemini',
    keys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    shape: /^AIza[A-Za-z0-9_-]{20,}$/, shapeLabel: 'AIza…' },
  { id: 'groq', label: 'Groq', keys: ['GROQ_API_KEY'],
    shape: /^gsk_[A-Za-z0-9_-]{20,}$/, shapeLabel: 'gsk_…' },
  { id: 'openrouter', label: 'OpenRouter', keys: ['OPENROUTER_API_KEY'],
    shape: /^sk-or-[A-Za-z0-9_-]{20,}$/, shapeLabel: 'sk-or-…' },
  { id: 'huggingface', label: 'Hugging Face',
    keys: ['HF_TOKEN', 'HUGGINGFACE_API_KEY', 'HUGGING_FACE_HUB_TOKEN'],
    shape: /^hf_[A-Za-z0-9_-]{20,}$/, shapeLabel: 'hf_…' },
  { id: 'replicate', label: 'Replicate', keys: ['REPLICATE_API_TOKEN'],
    shape: /^r8_[A-Za-z0-9_-]{20,}$/, shapeLabel: 'r8_…' },
  { id: 'xai', label: 'xAI', keys: ['XAI_API_KEY'],
    shape: /^xai-[A-Za-z0-9_-]{20,}$/, shapeLabel: 'xai-…' },
  { id: 'deepseek', label: 'DeepSeek', keys: ['DEEPSEEK_API_KEY'],
    shape: /^sk-[A-Za-z0-9_-]{20,}$/, shapeLabel: 'sk-…' },
  // Providers without a distinctive public prefix: presence/length only.
  { id: 'mistral', label: 'Mistral', keys: ['MISTRAL_API_KEY'], shape: null },
  { id: 'cohere', label: 'Cohere', keys: ['COHERE_API_KEY'], shape: null },
  { id: 'azure-openai', label: 'Azure OpenAI', keys: ['AZURE_OPENAI_API_KEY'], shape: null },
];

function llmProviderForKey(key) {
  return LLM_PROVIDERS.find((p) => p.keys.includes(key)) ?? null;
}

/** Which provider's key shape does this value match? (Shape only.) */
function llmShapeOwner(value) {
  // Distinctive prefixes first so sk-ant-/sk-or- are not read as OpenAI.
  const ordered = [...LLM_PROVIDERS].sort(
    (a, b) => (b.shapeLabel?.length ?? 0) - (a.shapeLabel?.length ?? 0));
  for (const p of ordered) {
    if (p.shape && p.shape.test(value)) return p;
  }
  return null;
}

/**
 * Validate LLM-related variables in an env object / env text / parsed env.
 *
 * Checks, without ever including a value in a message:
 * - known provider keys: present-but-empty, placeholder, wrong-provider
 *   shape (e.g. an Anthropic-shaped key in OPENAI_API_KEY), malformed shape
 * - `*_MODEL` / `LLM_MODEL`: empty or placeholder
 * - `*_BASE_URL` / `*_API_BASE` for LLM-ish prefixes: must be a URL,
 *   https unless localhost
 * - `*_TEMPERATURE`: number in [0, 2]; `*_MAX_TOKENS`: positive integer
 * - a model/base-url configured with no provider key present at all
 *
 * @returns {{ok:boolean, providers:string[], issues:object[]}}
 *   providers = provider ids with a present, well-shaped key.
 */
export function checkLlmConfig(input = {}) {
  const env = toParsed(input, 'env');
  const values = env.values;
  const issues = [];
  const add = (severity, code, key, message) =>
    issues.push({ severity, code, ...(key ? { key } : {}), message });
  const providers = [];
  let anyLlmSetting = false;

  for (const [key, raw] of Object.entries(values)) {
    const value = String(raw ?? '').trim();
    const provider = llmProviderForKey(key);
    if (provider) {
      anyLlmSetting = true;
      if (value === '') {
        add('warning', 'llm-key-empty', key,
          `${key} is present but empty; ${provider.label} calls will fail until it is set (or remove the key).`);
        continue;
      }
      if (isPlaceholder(value)) {
        add('error', 'llm-key-placeholder', key,
          `${key} still contains a placeholder value. Set a real ${provider.label} key in .env (never commit it).`);
        continue;
      }
      const owner = llmShapeOwner(value);
      if (owner && owner.id !== provider.id && provider.shape) {
        add('error', 'llm-key-wrong-provider', key,
          `${key} holds a value shaped like a ${owner.label} key (${owner.shapeLabel}), not a ${provider.label} key (${provider.shapeLabel}). It was probably pasted into the wrong variable.`);
        continue;
      }
      if (provider.shape && !provider.shape.test(value)) {
        add('warning', 'llm-key-shape', key,
          `${key} does not match the usual ${provider.label} key shape (${provider.shapeLabel}). Format check only — if your provider issued a different format, ignore this.`);
        continue;
      }
      if (!provider.shape && value.length < 16) {
        add('warning', 'llm-key-shape', key,
          `${key} looks too short for a ${provider.label} key. Format check only; the value is never printed.`);
        continue;
      }
      providers.push(provider.id);
      continue;
    }

    if (/(_MODEL$|^LLM_MODEL$)/.test(key) && /(LLM|OPENAI|ANTHROPIC|GEMINI|GOOGLE|GROQ|MISTRAL|COHERE|AZURE|MODEL)/.test(key)) {
      anyLlmSetting = true;
      if (value === '' || isPlaceholder(value)) {
        add('error', 'llm-model-missing', key,
          `${key} is ${value === '' ? 'empty' : 'a placeholder'}; set the model id your provider expects.`);
      } else if (/\s/.test(value)) {
        add('warning', 'llm-model-shape', key,
          `${key} contains whitespace; model ids normally have none — check for a pasted label or trailing comment.`);
      }
    }
    if (/(BASE_URL|API_BASE|ENDPOINT)$/.test(key) && /(LLM|OPENAI|ANTHROPIC|GEMINI|GOOGLE|GROQ|MISTRAL|COHERE|AZURE|AI)/.test(key)) {
      anyLlmSetting = true;
      let url = null;
      try { url = new URL(value); } catch { /* handled below */ }
      if (!url) {
        add('error', 'llm-base-url', key, `${key} is not a valid URL with a scheme (e.g. https://api.example.com/v1).`);
      } else if (url.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) {
        add('warning', 'llm-base-url-insecure', key,
          `${key} uses ${url.protocol}// for a non-localhost host; API keys would travel unencrypted. Use https.`);
      }
      if (url && (url.username || url.password)) {
        add('error', 'llm-base-url-credentials', key,
          `${key} embeds credentials in the URL. Move them to a dedicated key variable.`);
      }
    }
    if (/_TEMPERATURE$/.test(key) || key === 'LLM_TEMPERATURE') {
      anyLlmSetting = true;
      const n = Number(value);
      if (value === '' || !Number.isFinite(n) || n < 0 || n > 2) {
        add('error', 'llm-temperature', key,
          `${key} must be a number between 0 and 2 (most providers accept that range).`);
      }
    }
    if (/_MAX_(OUTPUT_)?TOKENS$/.test(key) || key === 'LLM_MAX_TOKENS') {
      anyLlmSetting = true;
      if (!/^\d+$/.test(value) || Number(value) <= 0) {
        add('error', 'llm-max-tokens', key, `${key} must be a positive integer.`);
      }
    }
  }

  if (anyLlmSetting && providers.length === 0 &&
      !issues.some((i) => i.code.startsWith('llm-key'))) {
    add('warning', 'llm-no-provider-key', null,
      'LLM settings are configured but no known provider API key is present. If you use a local/self-hosted endpoint, ignore this.');
  }
  return {
    ok: !issues.some((i) => i.severity === 'error'),
    providers,
    issues,
  };
}


// ------------------------------------------------------- code references
//
// Static scan for environment-variable reads in source code. This is a
// text scan, not a parser: it recognises the common literal forms below
// and deliberately misses dynamic lookups (`process.env[name]`), which
// no static tool can resolve. Comments and strings are not stripped, so
// a mention in a comment can count as a reference — treat
// `unreferenced-template-key` as a prompt to check, not proof of dead
// config. Nothing is executed and no values are read.

const REFERENCE_PATTERNS = [
  { kind: 'process.env', re: /\bprocess\.env\.([A-Za-z_][A-Za-z0-9_]*)/g },
  { kind: 'process.env', re: /\bprocess\.env\[\s*['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]\s*\]/g },
  { kind: 'import.meta.env', re: /\bimport\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g },
  { kind: 'import.meta.env', re: /\bimport\.meta\.env\[\s*['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]\s*\]/g },
  { kind: 'Bun.env', re: /\bBun\.env\.([A-Za-z_][A-Za-z0-9_]*)/g },
  { kind: 'Deno.env', re: /\bDeno\.env\.get\(\s*['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]\s*\)/g },
  { kind: 'os.environ', re: /\bos\.environ(?:\.get\(\s*|\[\s*)['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g },
  { kind: 'os.getenv', re: /\bos\.getenv\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g },
  { kind: 'ENV', re: /\bENV\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g },
  { kind: 'System.getenv', re: /\bSystem\.getenv\(\s*"([A-Za-z_][A-Za-z0-9_]*)"\s*\)/g },
  { kind: 'getenv', re: /(?<![\w.])getenv\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\)/g },
];

/**
 * Find literal environment-variable reads in source text.
 * @param {string} source
 * @param {{path?: string}} [opts] path is copied onto each reference.
 * @returns {{key:string, kind:string, line:number, path?:string}[]}
 *   sorted by line, then key. Every occurrence is returned.
 */
export function findEnvReferences(source, { path } = {}) {
  if (typeof source !== 'string') throw new TypeError('findEnvReferences expects a string');
  const refs = [];
  for (const { kind, re } of REFERENCE_PATTERNS) {
    for (const m of source.matchAll(re)) {
      const line = source.slice(0, m.index).split('\n').length;
      refs.push({ key: m[1], kind, line, ...(path ? { path } : {}) });
    }
  }
  return refs.sort((a, b) => a.line - b.line || a.key.localeCompare(b.key));
}

function normalizeReferences(input) {
  if (!input) return [];
  const out = [];
  for (const item of input) {
    if (typeof item === 'string') out.push({ key: item });
    else if (item && typeof item.key === 'string') out.push(item);
  }
  return out;
}

// ------------------------------------------------------ GitHub Actions

const escapeData = (s) => String(s)
  .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) => escapeData(s)
  .replace(/:/g, '%3A').replace(/,/g, '%2C');

/**
 * Issues as GitHub Actions workflow commands (`::error`/`::warning`),
 * one per line, so violations annotate the pull request instead of
 * scrolling by in the log. Template/env issues annotate that file when
 * `file` paths are supplied; code references annotate the source file
 * and line. A clean result renders as ''. Messages never contain
 * values, so annotations are as safe to publish as the text report.
 */
export function formatGitHubAnnotations(result, { envFile, exampleFile } = {}) {
  return result.issues.map((issue) => {
    const level = issue.severity === 'error' ? 'error' : 'warning';
    const file = issue.path
      ?? (issue.source === 'example' ? exampleFile : issue.source === 'env' ? envFile : undefined);
    const props = [
      ...(file ? [`file=${escapeProperty(file)}`] : []),
      ...(file && issue.line ? [`line=${issue.line}`] : []),
      `title=${escapeProperty(issue.code)}`,
    ].join(',');
    return `::${level} ${props}::${escapeData(issue.message)}`;
  }).join('\n');
}
