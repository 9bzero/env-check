import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkEnv, findEnvReferences, formatGitHubAnnotations } from '../src/index.js';

test('findEnvReferences recognises the common literal forms', () => {
  const source = [
    'const a = process.env.DATABASE_URL;',
    "const b = process.env['API_KEY'];",
    'const c = import.meta.env.VITE_API_URL;',
    'const d = Bun.env.PORT;',
    "const e = Deno.env.get('HOST');",
    'x = os.environ.get("REDIS_URL")',
    'y = os.getenv("QUEUE_URL")',
    "z = ENV['SMTP_HOST']",
    'String s = System.getenv("JAVA_HOME");',
    'const dyn = process.env[name]; // dynamic: not resolvable, skipped',
  ].join('\n');
  const refs = findEnvReferences(source, { path: 'app.js' });
  assert.deepEqual(refs.map((r) => r.key), [
    'DATABASE_URL', 'API_KEY', 'VITE_API_URL', 'PORT', 'HOST',
    'REDIS_URL', 'QUEUE_URL', 'SMTP_HOST', 'JAVA_HOME',
  ]);
  assert.equal(refs[0].line, 1);
  assert.equal(refs[0].path, 'app.js');
});

test('checkEnv flags code references the template does not document', () => {
  const result = checkEnv({
    example: 'PORT=3000\n',
    env: 'PORT=8080\n',
    referencedKeys: [{ key: 'PORT', path: 'src/app.js', line: 3 },
      { key: 'STRIPE_SECRET_KEY', path: 'src/pay.js', line: 9 }],
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.undocumented, ['STRIPE_SECRET_KEY']);
  const issue = result.issues.find((i) => i.code === 'undocumented-reference');
  assert.equal(issue.path, 'src/pay.js');
  assert.equal(issue.line, 9);
  assert.match(issue.message, /src\/pay\.js:9/);
});

test('warnUnreferenced is opt-in and needs a scan', () => {
  const base = { example: 'PORT=3000\nOLD_KEY=x\n', env: 'PORT=1\nOLD_KEY=y\n' };
  assert.equal(checkEnv({ ...base, referencedKeys: ['PORT'] }).issues.length, 0);
  const warned = checkEnv({ ...base, referencedKeys: ['PORT'], warnUnreferenced: true });
  assert.deepEqual(warned.issues.map((i) => i.code), ['unreferenced-template-key']);
  assert.equal(checkEnv({ ...base, warnUnreferenced: true }).issues.length, 0);
});

test('formatGitHubAnnotations annotates files and escapes properties', () => {
  const result = checkEnv({
    example: 'PORT=3000\n', env: 'PORT=eighty\n',
    referencedKeys: [{ key: 'NEW_KEY', path: 'src/a,b.js', line: 2 }],
  });
  const out = formatGitHubAnnotations(result, { envFile: '.env', exampleFile: '.env.example' });
  assert.match(out, /::error file=src\/a%2Cb\.js,line=2,title=undocumented-reference::/);
  assert.match(out, /title=invalid-type::PORT:/);
  assert.equal(formatGitHubAnnotations({ issues: [] }), '');
});

test('CLI --scan walks a directory and fails on undocumented keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'env-check-scan-'));
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, '.env.example'), 'PORT=3000\n');
  writeFileSync(join(dir, '.env'), 'PORT=8080\n');
  writeFileSync(join(dir, 'src', 'app.js'),
    'export const port = process.env.PORT;\nexport const key = process.env.NEW_API_KEY;\n');
  let stdout = '';
  try {
    execFileSync(process.execPath,
      ['src/cli.js', '--env', join(dir, '.env'), '--example', join(dir, '.env.example'),
        '--scan', join(dir, 'src')],
      { encoding: 'utf8' });
    assert.fail('expected exit 1');
  } catch (err) {
    stdout = err.stdout;
    assert.equal(err.status, 1);
  }
  assert.match(stdout, /undocumented-reference/);
  assert.match(stdout, /NEW_API_KEY/);
});
