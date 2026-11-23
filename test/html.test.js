import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkHtml } from '../src/html.js';

const rules = (html) => checkHtml(html).map((f) => f.rule);
const rtl = (body) => `<html dir="rtl" lang="ar"><body>${body}</body></html>`;

test('clean RTL email has no findings', () => {
  assert.deepEqual(checkHtml(rtl('<p>رمز التحقق: <bdi>482917</bdi></p>')), []);
});

test('missing-rtl-root: Arabic text with no dir=rtl ancestor', () => {
  const f = checkHtml('<html><body>\n<p>مرحبا بك</p></body></html>');
  assert.deepEqual(f.map((x) => x.rule), ['missing-rtl-root', 'missing-lang-ar']);
  assert.equal(f[0].severity, 'error');
  assert.equal(f[0].line, 2);
  assert.equal(f[1].severity, 'warning');
});

test('dir=rtl on a root table is accepted', () => {
  assert.deepEqual(rules('<html><body><table dir="rtl" lang="ar"><tr><td>مرحبا</td></tr></table></body></html>'), []);
});

test('lang=ar alone does not set direction', () => {
  assert.deepEqual(rules('<html lang="ar"><body><p>مرحبا</p></body></html>'), ['missing-rtl-root']);
});

test('explicit dir=ltr block with an Arabic word is not flagged', () => {
  assert.deepEqual(rules('<html lang="en"><body><p dir="ltr">Hello مرحبا</p></body></html>'), []);
});

test('ltr-align-in-rtl: text-align:left, float:left, align=left inside RTL', () => {
  assert.deepEqual(rules(rtl('<p style="text-align: left">مرحبا</p>')), ['ltr-align-in-rtl']);
  assert.deepEqual(rules(rtl('<div style="float:left !important">مرحبا</div>')), ['ltr-align-in-rtl']);
  assert.deepEqual(rules(rtl('<table><tr><td align="left">مرحبا</td></tr></table>')), ['ltr-align-in-rtl']);
  assert.deepEqual(rules(rtl('<p style="text-align:right">مرحبا</p>')), []);
  assert.deepEqual(rules(rtl('<p dir="ltr" style="text-align:left">Hello</p>')), []);
});

test('nested-ltr-rtl-ltr: LTR block inside RTL block inside explicit LTR', () => {
  const html = '<html dir="ltr" lang="en"><body><div dir="rtl" lang="ar"><p>مرحبا</p>\n<table dir="ltr"><tr><td>Hello</td></tr></table></div></body></html>';
  const f = checkHtml(html);
  assert.deepEqual(f.map((x) => x.rule), ['nested-ltr-rtl-ltr']);
  assert.equal(f[0].line, 2);
});

test('inline dir=ltr isolate inside RTL inside LTR is fine (that is the fix)', () => {
  assert.deepEqual(rules('<html dir="ltr"><body><div dir="rtl" lang="ar">الرمز <span dir="ltr">739-105</span></div></body></html>'), []);
});

test('unisolated-token: OTP, price, URL, Latin word in Arabic text', () => {
  const f = checkHtml(rtl('<p>رمز التحقق 482917 والمبلغ SAR 120 عبر https://x.io للخطة Pro</p>'));
  assert.deepEqual(f.map((x) => `${x.rule}:${x.kind}`), [
    'unisolated-token:otp', 'unisolated-token:price', 'unisolated-token:url', 'unisolated-token:latin',
  ]);
  assert.deepEqual(f.map((x) => x.severity), ['error', 'error', 'error', 'warning']);
});

test('token in a plain span still counts as inside the Arabic paragraph', () => {
  assert.deepEqual(rules(rtl('<p>طلبك <span>ORD-2026-0042</span> جاهز</p>')), ['unisolated-token']);
});

test('isolation by bdi, dir=ltr, unicode-bidi:isolate, LRM/RLM marks', () => {
  assert.deepEqual(rules(rtl('<p>طلبك <bdi>ORD-2026-0042</bdi> جاهز</p>')), []);
  assert.deepEqual(rules(rtl('<p>طلبك <a href="#" dir="ltr">ORD-2026-0042</a> جاهز</p>')), []);
  assert.deepEqual(rules(rtl('<p>طلبك <span style="unicode-bidi: isolate">ORD-2026-0042</span></p>')), []);
  assert.deepEqual(rules(rtl('<p>طلبك &lrm;ORD-2026-0042&lrm; جاهز</p>')), []);
  assert.deepEqual(rules(rtl('<p>طلبك ⁦ORD-2026-0042⁩ جاهز</p>')), []);
});

test('Arabic text inside an isolate is still checked on its own', () => {
  assert.deepEqual(rules(rtl('<p>Order: <span dir="rtl">طلبك ORD-2026-0042</span></p>')), ['unisolated-token']);
});

test('head, style and script content is ignored', () => {
  assert.deepEqual(rules('<html><head><title>مرحبا</title><style>p{}</style></head><body><p>Hello</p></body></html>'), []);
});

test('token line numbers follow newlines in text', () => {
  const f = checkHtml(rtl('<p>مرحبا\n\nرمزك 482917</p>'));
  assert.equal(f[0].line, 3);
});
