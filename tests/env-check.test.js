import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEnv, parseHints, inferType, validateType, isPlaceholder,
  secretReason, checkEnv, exitCodeFor, formatReport,
} from '../src/index.js';

const codes = (r) => r.issues.map((i) => i.code);

// ---------- parseEnv ----------

test('parses basic assignments, comments and blank lines', () => {
  const p = parseEnv('# hi\n\nA=1\nB=two\n');
  assert.deepEqual(p.values, { A: '1', B: 'two' });
  assert.equal(p.errors.length, 0);
});

test('handles export prefix, spaces and CRLF/BOM', () => {
  const p = parseEnv('\uFEFFexport A = 1\r\nB=2\r\n');
  assert.equal(p.values.A, '1');
  assert.equal(p.entries[0].exported, true);
  assert.equal(p.values.B, '2');
});

test('quoted values keep spaces, #, and escapes', () => {
  const p = parseEnv('A="hello # world"\nB=\'literal \\n\'\nC="line1\\nline2"\n');
  assert.equal(p.values.A, 'hello # world');
  assert.equal(p.values.B, 'literal \\n');
  assert.equal(p.values.C, 'line1\nline2');
});

test('inline comments only start after whitespace', () => {
  const p = parseEnv('A=3000 # the port\nB=#ff0000\nC=value#notcomment\n');
  assert.equal(p.values.A, '3000');
  assert.equal(p.entries[0].comment, 'the port');
  assert.equal(p.values.B, '#ff0000');
  assert.equal(p.values.C, 'value#notcomment');
});

test('empty values and values containing =', () => {
  const p = parseEnv('A=\nB=key=value=more\n');
  assert.equal(p.values.A, '');
  assert.equal(p.values.B, 'key=value=more');
});

test('multi-line double-quoted values', () => {
  const p = parseEnv('KEY="-----BEGIN-----\nabc\n-----END-----"\nNEXT=1\n');
  assert.equal(p.values.KEY, '-----BEGIN-----\nabc\n-----END-----');
  assert.equal(p.values.NEXT, '1');
});

test('duplicates reported, last value wins', () => {
  const p = parseEnv('A=1\nB=2\nA=3\n');
  assert.equal(p.values.A, '3');
  assert.deepEqual(p.duplicates, [{ key: 'A', lines: [1, 3] }]);
});

test('invalid lines and keys are errors without echoing content', () => {
  const p = parseEnv('not an assignment with s3cr3t\n9BAD=1\nOK=1\n');
  assert.equal(p.errors.length, 2);
  assert.equal(p.errors[0].code, 'invalid-line');
  assert.equal(p.errors[1].code, 'invalid-key');
  assert.ok(!JSON.stringify(p.errors).includes('s3cr3t'));
  assert.equal(p.values.OK, '1');
});

test('preceding comments attach to the next key, blank line resets', () => {
  const p = parseEnv('# type: url\nA=x\n\n# stray\n\nB=y\n');
  assert.deepEqual(p.entries[0].precedingComments, ['type: url']);
  assert.deepEqual(p.entries[1].precedingComments, []);
});

// ---------- hints / types ----------

test('parseHints reads type, enum, range and optional', () => {
  assert.deepEqual(parseHints(['type: url']), { type: 'url' });
  assert.deepEqual(parseHints(['@type bool']), { type: 'boolean' });
  const e = parseHints(['type: enum(dev, staging|prod)']);
  assert.equal(e.type, 'enum');
  assert.deepEqual(e.enumValues, ['dev', 'staging', 'prod']);
  const r = parseHints(['type: number min=1 max=100']);
  assert.equal(r.min, 1); assert.equal(r.max, 100);
  assert.equal(parseHints(['optional']).optional, true);
  assert.equal(parseHints(['required=false']).optional, true);
});

test('inferType: hint beats name beats example shape', () => {
  assert.equal(inferType('APP_PORT', '', {}).type, 'port');
  assert.equal(inferType('APP_PORT', '', { type: 'string' }).type, 'string');
  assert.equal(inferType('SERVICE_URL').type, 'url');
  assert.equal(inferType('FEATURE_ENABLED').type, 'boolean');
  assert.equal(inferType('IS_ADMIN').type, 'boolean');
  assert.equal(inferType('MAX_RETRIES').type, 'integer');
  assert.equal(inferType('TIMEOUT_MS').type, 'number');
  assert.equal(inferType('SUPPORT_EMAIL').type, 'email');
  assert.equal(inferType('WHATEVER', 'true').type, 'boolean');
  assert.equal(inferType('WHATEVER', '42').type, 'integer');
  assert.equal(inferType('WHATEVER', 'https://x.dev').type, 'url');
  assert.equal(inferType('WHATEVER', 'hello').type, null);
  // A placeholder example must not drive inference.
  assert.equal(inferType('WHATEVER', 'your-value-here').type, null);
});

test('validateType covers each type', () => {
  assert.equal(validateType('port', '3000'), null);
  assert.match(validateType('port', '0'), /out of range/);
  assert.match(validateType('port', '70000'), /out of range/);
  assert.match(validateType('port', 'http'), /port/);
  assert.equal(validateType('boolean', 'Yes'), null);
  assert.match(validateType('boolean', 'maybe'), /boolean/);
  assert.equal(validateType('number', '-1.5e3'), null);
  assert.match(validateType('number', '1,000'), /number/);
  assert.match(validateType('number', '10s'), /number/);
  assert.equal(validateType('integer', '-3'), null);
  assert.match(validateType('integer', '3.5'), /integer/);
  assert.equal(validateType('url', 'postgres://u:p@host:5432/db'), null);
  assert.match(validateType('url', 'localhost:3000'), /URL/);
  assert.equal(validateType('email', 'a@b.co'), null);
  assert.match(validateType('email', 'a@b'), /email/);
  assert.equal(validateType('enum', 'prod', { enumValues: ['dev', 'prod'] }), null);
  assert.match(validateType('enum', 'qa', { enumValues: ['dev', 'prod'] }), /one of/);
  assert.equal(validateType('number', '5', { min: 10 }), 'must be at least 10');
  assert.equal(validateType('json', '{"a":1}'), null);
  assert.match(validateType('json', '{nope'), /JSON/);
});

// ---------- placeholders & secrets ----------

test('isPlaceholder recognises template values, not real ones', () => {
  for (const v of ['changeme', 'your-api-key-here', '<insert key>', 'xxx', 'TODO',
    '${API_KEY}', 'https://example.com', 'sk-xxxx', 'replace-me', '****']) {
    assert.equal(isPlaceholder(v), true, v);
  }
  for (const v of ['', 'prod', 'localhost', '3000', 'none', 'https://api.myapp.dev']) {
    assert.equal(isPlaceholder(v), false, v);
  }
});

test('secretReason finds known credential shapes', () => {
  assert.match(secretReason('API_KEY', 'sk-proj-abcdefghijklmnopqrstuv'), /secret key|API key/);
  assert.match(secretReason('GH', 'ghp_' + 'a'.repeat(30)), /GitHub/);
  assert.match(secretReason('AWS', 'AKIAIOSFODNN7EXAMPLE'), /AWS/);
  assert.match(secretReason('DB', 'postgres://app:s3cr3tP4ss@db.internal:5432/app'), /password/);
  assert.match(secretReason('JWT_SECRET', 'a'.repeat(32).replace(/a/g, '0123456789abcdef'[3])), /hex|high-entropy/);
  assert.equal(secretReason('API_KEY', 'your-api-key-here'), null);
  assert.equal(secretReason('DATABASE_URL', 'postgres://user:password@localhost:5432/app'), null);
  assert.equal(secretReason('APP_NAME', 'my-cool-application-name'), null);
});

// ---------- checkEnv ----------

const EXAMPLE = `# type: url
DATABASE_URL=postgres://user:password@localhost:5432/app
PORT=3000
# type: enum(dev,staging,prod)
APP_ENV=dev
API_KEY=your-api-key-here
# optional
SENTRY_DSN=
`;

test('a complete env passes', () => {
  const r = checkEnv({
    example: EXAMPLE,
    env: 'DATABASE_URL=postgres://u:p@db:5432/app\nPORT=8080\nAPP_ENV=prod\nAPI_KEY=real-key-value-123\n',
  });
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  assert.equal(exitCodeFor(r), 0);
  assert.equal(r.summary.checked, 5);
});

test('missing, empty, extra and placeholder are each reported', () => {
  const r = checkEnv({
    example: EXAMPLE,
    env: 'PORT=\nAPP_ENV=dev\nAPI_KEY=your-api-key-here\nEXTRA=1\n',
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['DATABASE_URL']);
  assert.deepEqual(r.empty, ['PORT']);
  assert.deepEqual(r.extra, ['EXTRA']);
  assert.ok(codes(r).includes('placeholder-value'));
  assert.ok(codes(r).includes('extra-key'));
  // Optional SENTRY_DSN missing is fine.
  assert.ok(!r.missing.includes('SENTRY_DSN'));
});

test('extra keys warn but do not fail unless strict', () => {
  const env = 'DATABASE_URL=postgres://u:p@db/app\nPORT=1\nAPP_ENV=dev\nAPI_KEY=k\nEXTRA=1\n';
  assert.equal(checkEnv({ example: EXAMPLE, env }).ok, true);
  assert.equal(checkEnv({ example: EXAMPLE, env, strict: true }).ok, false);
  const allowed = checkEnv({ example: EXAMPLE, env, allowExtra: true });
  assert.equal(allowed.issues.length, 0);
  assert.deepEqual(allowed.extra, ['EXTRA']); // still listed, just not an issue
});

test('type errors from naming, hints and example shape', () => {
  const r = checkEnv({
    example: 'PORT=3000\nAPP_URL=https://x.dev\nDEBUG=false\n# type: enum(a,b)\nMODE=a\n',
    env: 'PORT=eighty\nAPP_URL=not a url\nDEBUG=perhaps\nMODE=c\n',
  });
  assert.equal(r.issues.filter((i) => i.code === 'invalid-type').length, 4);
});

test('secret committed in the example is an error', () => {
  const r = checkEnv({
    example: 'API_KEY=sk-proj-abcdefghijklmnopqrstuvwx\n',
    env: 'API_KEY=some-real-value\n',
  });
  assert.ok(codes(r).includes('secret-in-example'));
  assert.equal(r.ok, false);
  // The secret itself must never appear in the report.
  assert.ok(!JSON.stringify(r).includes('abcdefghijklmnopqrstuvwx'));
});

test('non-placeholder dummy in a secret key warns; placeholder does not', () => {
  const warn = checkEnv({ example: 'API_KEY=abcdef123456\n', env: 'API_KEY=real\n' });
  assert.ok(codes(warn).includes('possible-secret-in-example'));
  const clean = checkEnv({ example: 'API_KEY=your-key-here\n', env: 'API_KEY=real\n' });
  assert.equal(clean.issues.length, 0);
});

test('copying the example secret verbatim is an error', () => {
  const r = checkEnv({ example: 'SESSION_SECRET=abcdef123456\n', env: 'SESSION_SECRET=abcdef123456\n' });
  assert.ok(codes(r).includes('copied-example-secret'));
  // But copying a non-secret default is normal.
  const ok = checkEnv({ example: 'PORT=3000\n', env: 'PORT=3000\n' });
  assert.equal(ok.ok, true);
});

test('duplicates in both files warn', () => {
  const r = checkEnv({ example: 'A=1\nA=2\n', env: 'A=1\nA=1\n' });
  assert.equal(r.issues.filter((i) => i.code === 'duplicate-key').length, 2);
});

test('allowEmpty / optional / ignore / type overrides', () => {
  const example = 'A=1\nB=2\nC=3\nD=hello\n';
  const env = 'A=\nD=not-a-url\n';
  const r = checkEnv({ example, env, allowEmpty: ['A'], optional: ['B'], ignore: ['C'], types: { D: 'url' } });
  assert.deepEqual(codes(r), ['invalid-type']);
  const r2 = checkEnv({ example, env: 'A=\nB=2\nC=3\nD=hello\n', allowEmpty: ['A'] });
  assert.equal(r2.ok, true);
});

test('accepts plain objects as input', () => {
  const r = checkEnv({ example: { PORT: '3000' }, env: { PORT: 'nope' } });
  assert.ok(codes(r).includes('invalid-type'));
});

test('invalid lines in either file are errors', () => {
  const r = checkEnv({ example: 'A=1\nbroken line\n', env: 'A=1\nalso broken\n' });
  assert.equal(r.issues.filter((i) => i.code === 'invalid-line').length, 2);
  assert.equal(r.ok, false);
});

test('formatReport is value-free and summarises', () => {
  const r = checkEnv({ example: 'API_KEY=your-key-here\nPORT=3000\n', env: 'API_KEY=super-secret-value\n' });
  const text = formatReport(r);
  assert.ok(!text.includes('super-secret-value'));
  assert.match(text, /missing-key/);
  assert.match(text, /1 error\(s\), 0 warning\(s\)/);
  const okText = formatReport(checkEnv({ example: 'A=1\n', env: 'A=2\n' }));
  assert.match(okText, /✓/);
});

test('result is JSON-serialisable', () => {
  const r = checkEnv({ example: EXAMPLE, env: 'PORT=1\n' });
  assert.deepEqual(JSON.parse(JSON.stringify(r)).summary, r.summary);
});
