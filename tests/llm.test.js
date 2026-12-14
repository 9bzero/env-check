import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEnv, checkLlmConfig } from '../src/index.js';

// Obviously fake, shape-only values (repeated characters, not real keys).
const FAKE_OPENAI = 'sk-' + 'a'.repeat(32);
const FAKE_ANTHROPIC = 'sk-ant-' + 'b'.repeat(32);

test('well-shaped provider key passes, value never in messages', () => {
  const r = checkLlmConfig({ OPENAI_API_KEY: FAKE_OPENAI, OPENAI_MODEL: 'gpt-example' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.providers, ['openai']);
  assert.ok(!JSON.stringify(r).includes(FAKE_OPENAI));
});

test('anthropic-shaped key in OPENAI_API_KEY is flagged as wrong provider', () => {
  const r = checkLlmConfig({ OPENAI_API_KEY: FAKE_ANTHROPIC });
  assert.equal(r.ok, false);
  assert.ok(r.issues.some(i => i.code === 'llm-key-wrong-provider'));
  assert.ok(!JSON.stringify(r).includes(FAKE_ANTHROPIC));
});

test('placeholder and empty keys are flagged without echoing values', () => {
  const r = checkLlmConfig({ ANTHROPIC_API_KEY: 'your-api-key-here', GROQ_API_KEY: '' });
  assert.ok(r.issues.some(i => i.code === 'llm-key-placeholder'));
  assert.ok(r.issues.some(i => i.code === 'llm-key-empty'));
});

test('model, base url, temperature and max tokens sanity', () => {
  const r = checkLlmConfig({
    OPENAI_API_KEY: FAKE_OPENAI,
    OPENAI_MODEL: '',
    OPENAI_BASE_URL: 'http://api.example.com/v1',
    LLM_TEMPERATURE: '3.5',
    LLM_MAX_TOKENS: '-10',
  });
  const codes = r.issues.map(i => i.code);
  for (const c of ['llm-model-missing', 'llm-base-url-insecure', 'llm-temperature', 'llm-max-tokens'])
    assert.ok(codes.includes(c), c);
  const local = checkLlmConfig({ OPENAI_API_KEY: FAKE_OPENAI, OPENAI_BASE_URL: 'http://localhost:11434/v1' });
  assert.equal(local.issues.length, 0);
});

test('checkEnv --llm integration merges issues and reports providers', () => {
  const r = checkEnv({
    example: 'OPENAI_API_KEY=your-key-here\n',
    env: `OPENAI_API_KEY=${FAKE_ANTHROPIC}\n`,
    llm: true,
  });
  assert.equal(r.ok, false);
  assert.ok(r.issues.some(i => i.code === 'llm-key-wrong-provider'));
  assert.deepEqual(r.llm.providers, []);
  assert.ok(!JSON.stringify(r).includes(FAKE_ANTHROPIC));
});
