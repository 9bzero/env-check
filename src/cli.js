#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { checkEnv, formatReport, exitCodeFor } from './index.js';

const HELP = `env-check — validate .env against .env.example

Usage:
  env-check [--env <path>] [--example <path>] [options]
  env-check <env-path> <example-path> [options]

Options:
  --env <path>        env file to check        (default: .env)
  --example <path>    template file            (default: .env.example)
  --json              print the full result as JSON
  --strict            warnings also fail (exit 1)
  --llm               also validate LLM provider config (key presence/format only, values never printed)
  --allow-extra       do not warn about keys missing from the template
  --allow-empty <k>   key may be present but empty (repeatable, comma list ok)
  --optional <k>      key may be missing or empty (repeatable, comma list ok)
  --ignore <k>        skip a key entirely (repeatable, comma list ok)
  --type <k>=<type>   force a type: url|port|boolean|number|integer|email|uuid|semver|enum(a,b)|json|string
  --quiet             print nothing on success
  -h, --help          show this help
  -v, --version       show version

Type hints can also live in .env.example comments:
  # type: url
  DATABASE_URL=postgres://user:password@localhost:5432/app
  # type: enum(dev,staging,prod)
  APP_ENV=dev
  # type: uuid
  TENANT_ID=550e8400-e29b-41d4-a716-446655440000
  # type: semver
  MIN_CLIENT_VERSION=1.2.3
  # optional
  SENTRY_DSN=

Exit codes: 0 = ok, 1 = issues found, 2 = usage or file error.
Reports contain key names only — never values — so they are safe for CI logs.`;

function fail(message) {
  console.error(`env-check: ${message}`);
  console.error('Run "env-check --help" for usage.');
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    env: '.env', example: '.env.example', json: false, strict: false,
    allowExtra: false, quiet: false, llm: false, allowEmpty: [], optional: [], ignore: [], types: {},
  };
  const positional = [];
  const listFlags = { '--allow-empty': 'allowEmpty', '--optional': 'optional', '--ignore': 'ignore' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const flag = arg.startsWith('--') && eq !== -1 ? arg.slice(0, eq) : arg;
    const inlineValue = arg.startsWith('--') && eq !== -1 ? arg.slice(eq + 1) : undefined;
    const takeValue = () => {
      if (inlineValue !== undefined) return inlineValue;
      if (i + 1 >= argv.length) fail(`${flag} needs a value`);
      return argv[++i];
    };
    switch (flag) {
      case '-h': case '--help': console.log(HELP); process.exit(0); break;
      case '-v': case '--version': {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        console.log(pkg.version);
        process.exit(0);
        break;
      }
      case '--env': opts.env = takeValue(); break;
      case '--example': opts.example = takeValue(); break;
      case '--json': opts.json = true; break;
      case '--strict': opts.strict = true; break;
      case '--llm': opts.llm = true; break;
      case '--allow-extra': opts.allowExtra = true; break;
      case '--quiet': opts.quiet = true; break;
      case '--type': {
        const pair = takeValue();
        const at = pair.indexOf('=');
        if (at === -1) fail(`--type expects KEY=type, got "${pair}"`);
        opts.types[pair.slice(0, at)] = pair.slice(at + 1);
        break;
      }
      default:
        if (listFlags[flag]) {
          opts[listFlags[flag]].push(...takeValue().split(',').map((s) => s.trim()).filter(Boolean));
        } else if (arg.startsWith('-')) {
          fail(`unknown option "${arg}"`);
        } else {
          positional.push(arg);
        }
    }
  }
  if (positional.length > 2) fail('expected at most two paths: <env> <example>');
  if (positional[0]) opts.env = positional[0];
  if (positional[1]) opts.example = positional[1];
  return opts;
}

function read(path, label, hint) {
  try {
    return readFileSync(path, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') fail(`${label} file not found: ${path}${hint ? `\n  ${hint}` : ''}`);
    fail(`cannot read ${label} file ${path}: ${err.message}`);
  }
}

const opts = parseArgs(process.argv.slice(2));
const exampleText = read(opts.example, 'example', 'Create one listing every key your app needs (with placeholder values, never real secrets).');
const envText = read(opts.env, 'env', `Copy the template first: cp ${opts.example} ${opts.env}`);

const result = checkEnv({
  example: exampleText,
  env: envText,
  strict: opts.strict,
  allowExtra: opts.allowExtra,
  allowEmpty: opts.allowEmpty,
  optional: opts.optional,
  ignore: opts.ignore,
  types: opts.types,
  llm: opts.llm,
});

if (opts.json) {
  console.log(JSON.stringify(result, null, 2));
} else if (!(opts.quiet && result.ok && result.issues.length === 0)) {
  const color = process.stdout.isTTY && !process.env.NO_COLOR;
  console.log(formatReport(result, { color }));
}
process.exit(exitCodeFor(result));
