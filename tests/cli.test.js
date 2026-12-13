import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));

function setup(example, env) {
  const dir = mkdtempSync(join(tmpdir(), 'env-check-'));
  if (example !== null) writeFileSync(join(dir, '.env.example'), example);
  if (env !== null) writeFileSync(join(dir, '.env'), env);
  return dir;
}
const run = (cwd, args = []) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

test('exit 0 and a tick when env matches the template', () => {
  const dir = setup('PORT=3000\n', 'PORT=8080\n');
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /✓/);
});

test('exit 1 with findings when keys are missing', () => {
  const dir = setup('PORT=3000\nAPI_KEY=your-key-here\n', 'PORT=8080\n');
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /API_KEY/);
});

test('--json prints machine-readable result', () => {
  const dir = setup('PORT=3000\n', 'PORT=abc\n');
  const r = run(dir, ['--json']);
  assert.equal(r.status, 1);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.issues[0].code, 'invalid-type');
});

test('exit 2 when a file is missing, with a helpful hint', () => {
  const dir = setup('PORT=3000\n', null);
  const r = run(dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not found/);
  assert.match(r.stderr, /cp \.env\.example \.env/);
});

test('exit 2 on unknown flags', () => {
  const dir = setup('A=1\n', 'A=1\n');
  assert.equal(run(dir, ['--nope']).status, 2);
});

test('positional paths and --allow-empty / --strict', () => {
  const dir = setup('A=1\nB=2\n', 'A=\nB=2\nEXTRA=3\n');
  assert.equal(run(dir).status, 1); // A empty
  assert.equal(run(dir, ['--allow-empty', 'A']).status, 0); // extra only warns
  assert.equal(run(dir, ['--allow-empty=A', '--strict']).status, 1);
  assert.equal(run(dir, ['.env', '.env.example', '--allow-empty', 'A', '--allow-extra']).status, 0);
});

test('--help and --version exit 0', () => {
  const dir = setup(null, null);
  assert.equal(run(dir, ['--help']).status, 0);
  assert.match(run(dir, ['--help']).stdout, /Exit codes/);
  assert.match(run(dir, ['--version']).stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('--quiet prints nothing on success', () => {
  const dir = setup('A=1\n', 'A=2\n');
  const r = run(dir, ['--quiet']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});
