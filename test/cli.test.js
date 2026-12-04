import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '../src/cli.js';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const go = (...argv) => run(argv, { cwd });

test('clean files exit 0', () => {
  const r = go('check', 'examples/otp-good.eml', 'examples/order-template.html');
  assert.equal(r.code, 0);
  assert.match(r.out, /No bidi problems in 2 files/);
});

test('errors exit 1 with file:line text output, sorted by line', () => {
  const r = go('check', 'examples/otp-bad.eml');
  assert.equal(r.code, 1);
  const lines = r.out.trim().split('\n');
  assert.match(lines[0], /^examples\/otp-bad\.eml:3 +error +subject-not-encoded /);
  assert.match(lines[1], /^examples\/otp-bad\.eml:11 +error +text-html-parity /);
  assert.match(lines.at(-1), /5 errors, 0 warnings in 1 file/);
});

test('globs expand', () => {
  const r = go('check', 'examples/*.eml', '--json');
  const j = JSON.parse(r.out);
  assert.equal(j.files, 2);
  assert.equal(j.errors, 5);
  assert.ok(j.findings.every((f) => f.file === 'examples/otp-bad.eml'));
});

test('--format github prints workflow annotations', () => {
  const r = go('check', 'examples/otp-bad.eml', '--format', 'github');
  const first = r.out.split('\n')[0];
  assert.match(first, /^::error file=examples\/otp-bad\.eml,line=3,title=bidimail subject-not-encoded::/);
});

test('--fixtures exposes a placeholder bug, once per line and rule', () => {
  assert.equal(go('check', 'examples/order-template.html').code, 0);
  const r = go('check', 'examples/order-template.html', '--fixtures', '--json');
  const j = JSON.parse(r.out);
  assert.equal(r.code, 1);
  assert.deepEqual(j.findings.map((f) => `${f.line}:${f.rule}:${f.kind}`), ['4:unisolated-token:order']);
  assert.match(j.findings[0].message, /^\[fixture:msa\] /);
});

test('usage errors exit 2', () => {
  assert.equal(go().code, 2);
  assert.equal(go('lint', 'x.html').code, 2);
  assert.equal(go('check').code, 2);
  assert.equal(go('check', 'nope.html').code, 2);
  assert.equal(go('check', 'package.json').code, 2);
  assert.equal(go('check', 'x.html', '--format', 'xml').code, 2);
});

test('bin script runs and sets the exit code', () => {
  const bin = fileURLToPath(new URL('../bin/bidimail.js', import.meta.url));
  assert.match(execFileSync(process.execPath, [bin, '--version'], { encoding: 'utf8' }), /^\d+\.\d+\.\d+/);
  assert.throws(() => execFileSync(process.execPath, [bin, 'check', 'examples/otp-bad.eml'], { cwd, stdio: 'pipe' }),
    (e) => e.status === 1);
});

test('a glob skips non-email files; a named one is still an error', () => {
  const r = go('check', '{README.md,examples/*.eml}', '--json');
  assert.equal(JSON.parse(r.out).files, 2);
  assert.equal(go('check', 'README.md').code, 2);
});

test('--fixtures does not report the 8-bit subject it created itself', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bidimail-'));
  const src = readFileSync(path.join(cwd, 'examples/otp-good.eml'), 'latin1')
    .replace(/^Subject: .*$/m, 'Subject: Order {{order_id}}');
  writeFileSync(path.join(dir, 't.eml'), src, 'latin1');
  const j = JSON.parse(run(['check', 't.eml', '--fixtures', '--json'], { cwd: dir }).out);
  assert.deepEqual(j.findings.filter((f) => f.rule === 'subject-not-encoded'), []);
});
