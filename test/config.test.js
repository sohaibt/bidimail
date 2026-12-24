import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyConfig, loadConfig } from '../src/config.js';
import { run } from '../src/cli.js';

test('loadConfig auto-discovers .bidimailrc.json and normalizes warn', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bidimail-cfg-'));
  writeFileSync(path.join(dir, '.bidimailrc.json'), JSON.stringify({
    rules: { 'missing-lang-ar': 'off', 'unisolated-token': 'warn' },
  }));
  const config = loadConfig({ cwd: dir });
  assert.deepEqual(config.rules, { 'missing-lang-ar': 'off', 'unisolated-token': 'warning' });
});

test('applyConfig drops off rules and overrides severity', () => {
  const findings = [
    { rule: 'missing-lang-ar', severity: 'warning', message: 'a' },
    { rule: 'unisolated-token', severity: 'error', message: 'b' },
  ];
  const out = applyConfig(findings, { rules: { 'missing-lang-ar': 'off', 'unisolated-token': 'warning' } });
  assert.deepEqual(out, [{ rule: 'unisolated-token', severity: 'warning', message: 'b' }]);
});

test('invalid config exits 2', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bidimail-cfg-'));
  writeFileSync(path.join(dir, 't.html'), '<html dir="rtl" lang="ar"><body><p>مرحبا</p></body></html>');
  writeFileSync(path.join(dir, 'bad.json'), '{');
  writeFileSync(path.join(dir, 'unknown.json'), JSON.stringify({ rules: { nope: 'off' } }));
  writeFileSync(path.join(dir, 'sev.json'), JSON.stringify({ rules: { 'missing-lang-ar': 'fatal' } }));
  assert.equal(run(['check', 't.html', '--config', 'bad.json'], { cwd: dir }).code, 2);
  assert.equal(run(['check', 't.html', '--config', 'missing.json'], { cwd: dir }).code, 2);
  assert.equal(run(['check', 't.html', '--config', 'unknown.json'], { cwd: dir }).code, 2);
  assert.equal(run(['check', 't.html', '--config', 'sev.json'], { cwd: dir }).code, 2);
});

test('CLI --config=path turns an error into a warning', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bidimail-cfg-'));
  writeFileSync(path.join(dir, 't.html'), '<html dir="rtl" lang="ar"><body><p>رمز 482917</p></body></html>');
  writeFileSync(path.join(dir, 'cfg.json'), JSON.stringify({ rules: { 'unisolated-token': 'warn' } }));
  const r = run(['check', 't.html', '--config=cfg.json', '--json'], { cwd: dir });
  const j = JSON.parse(r.out);
  assert.equal(r.code, 0);
  assert.equal(j.errors, 0);
  assert.equal(j.warnings, 1);
  assert.equal(j.findings[0].severity, 'warning');
});
