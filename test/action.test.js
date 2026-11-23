import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const yml = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');

test('action.yml is a composite action that runs the CLI with github annotations', () => {
  assert.match(yml, /using: composite/);
  assert.match(yml, /bin\/bidimail\.js/);
  assert.match(yml, /--format github/);
  assert.match(yml, /--fixtures/);
});

test('action inputs reach the shell only through env vars (no script injection)', () => {
  const uses = yml.split('\n').filter((l) => l.includes('${{ inputs.'));
  assert.ok(uses.length >= 2);
  for (const l of uses) assert.match(l, /^\s+[A-Z_]+: \$\{\{ inputs\.\w+ \}\}$/);
});
