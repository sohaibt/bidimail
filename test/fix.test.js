import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkHtml } from '../src/html.js';
import { fixHtml } from '../src/fix.js';
import { run } from '../src/cli.js';

test('fixHtml wraps unisolated tokens in bdi', () => {
  const html = '<html dir="rtl" lang="ar"><body><p>رمز التحقق 482917</p></body></html>';
  const once = fixHtml(html);
  assert.equal(once.changed, true);
  assert.match(once.html, /<bdi>482917<\/bdi>/);
  assert.deepEqual(checkHtml(once.html), []);
  const twice = fixHtml(once.html);
  assert.equal(twice.changed, false);
  assert.equal(twice.html, once.html);
});

test('fixHtml adds dir=rtl on html, else body, else table', () => {
  assert.match(fixHtml('<html><body><p>مرحبا</p></body></html>').html, /<html dir="rtl">/);
  assert.match(fixHtml('<body><p>مرحبا</p></body>').html, /<body dir="rtl">/);
  assert.match(fixHtml('<table><tr><td>مرحبا</td></tr></table>').html, /<table dir="rtl">/);
  const commented = fixHtml('<!-- <html> --><body><p>مرحبا</p></body>');
  assert.match(commented.html, /^<!-- <html> --><body dir="rtl">/);
});

test('fixHtml does not rewrite entities or already isolated tokens', () => {
  const isolated = '<html dir="rtl" lang="ar"><body><p>طلبك <bdi>ORD-1</bdi> جاهز</p></body></html>';
  assert.equal(fixHtml(isolated).changed, false);
  const entity = '<html dir="rtl" lang="ar"><body><p>طلبك ORD-1 &amp; جاهز</p></body></html>';
  const fixed = fixHtml(entity);
  assert.match(fixed.html, /&amp;/);
  assert.doesNotMatch(fixed.html, /&amp;<bdi>/);
});

test('fixHtml respects off rules', () => {
  const html = '<html><body><p>رمز 482917</p></body></html>';
  const noToken = fixHtml(html, { rules: { 'unisolated-token': 'off' } });
  assert.doesNotMatch(noToken.html, /<bdi>/);
  const noDir = fixHtml(html, { rules: { 'missing-rtl-root': 'off' } });
  assert.doesNotMatch(noDir.html, /dir="rtl"/);
});

test('CLI --fix rewrites html, leaves eml alone, and rejects --fixtures', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bidimail-fix-'));
  const htmlPath = path.join(dir, 't.html');
  const emlPath = path.join(dir, 't.eml');
  writeFileSync(htmlPath, '<html dir="rtl" lang="ar"><body><p>رمز 482917</p></body></html>');
  writeFileSync(emlPath, 'Subject: hi\n\nمرحبا 482917\n');
  const beforeEml = readFileSync(emlPath, 'utf8');
  const r = run(['check', 't.html', '--fix'], { cwd: dir });
  assert.equal(r.code, 0);
  assert.match(readFileSync(htmlPath, 'utf8'), /<bdi>482917<\/bdi>/);
  run(['check', 't.eml', '--fix'], { cwd: dir });
  assert.equal(readFileSync(emlPath, 'utf8'), beforeEml);
  assert.equal(run(['check', 't.html', '--fix', '--fixtures'], { cwd: dir }).code, 2);
});
