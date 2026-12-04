import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEml, decodeHeader, parseEml } from '../src/eml.js';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const subj = (s) => `=?UTF-8?B?${b64(s)}?=`;
const HTML = '<html dir="rtl" lang="ar"><body><p>رمز التحقق: <bdi>482917</bdi></p></body></html>';
const TEXT = 'رمز التحقق: 482917';

function eml({ subject = subj('رمز التحقق الخاص بك'), text = TEXT, html = HTML, charset = 'utf-8', htmlEnc = '8bit' } = {}) {
  const parts = [];
  if (text !== null) parts.push(`Content-Type: text/plain; charset=${charset}\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${text}\r\n`);
  if (html !== null) {
    const body = htmlEnc === 'base64' ? b64(html) : html;
    parts.push(`Content-Type: text/html; charset="${charset}"\r\nContent-Transfer-Encoding: ${htmlEnc}\r\n\r\n${body}\r\n`);
  }
  return `From: a@example.com\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative;\r\n boundary="b1"\r\n\r\n`
    + parts.map((p) => `--b1\r\n${p}`).join('') + '--b1--\r\n';
}
const rules = (raw) => checkEml(raw).map((f) => f.rule);

test('decodeHeader handles B and Q encoded words', () => {
  assert.equal(decodeHeader(subj('طلبك جاهز')), 'طلبك جاهز');
  assert.equal(decodeHeader('=?utf-8?Q?=D8=B7=D9=84=D8=A8_1?= =?utf-8?Q?x?='), 'طلب 1x');
});

test('parseEml finds both alternative parts and decodes base64', () => {
  const p = parseEml(eml({ htmlEnc: 'base64' }));
  assert.deepEqual(p.parts.map((x) => x.type), ['text/plain', 'text/html']);
  assert.equal(p.parts[1].text, HTML);
  assert.equal(p.subject, 'رمز التحقق الخاص بك');
});

test('clean email has no findings', () => {
  assert.deepEqual(checkEml(eml()), []);
});

test('eml-charset: non UTF-8 or missing charset', () => {
  assert.deepEqual([...new Set(rules(eml({ charset: 'windows-1256', text: 'x 482917', html: '<p dir="rtl" lang="ar">x <bdi>482917</bdi></p>' })))], ['eml-charset']);
  const single = 'Subject: hi\r\nContent-Type: text/plain\r\n\r\nhello\r\n';
  assert.deepEqual(rules(single), ['eml-charset']);
});

test('subject-not-encoded: raw 8-bit Arabic subject', () => {
  const f = checkEml(eml({ subject: 'رمز التحقق' }));
  assert.deepEqual(f.map((x) => x.rule), ['subject-not-encoded']);
  assert.equal(f[0].line, 2);
});

test('subject-bidi-edge: Latin/number start or punctuation end', () => {
  assert.deepEqual(rules(eml({ subject: subj('OTP رمز التحقق') })), ['subject-bidi-edge']);
  assert.deepEqual(rules(eml({ subject: subj('482917 هو رمزك') })), ['subject-bidi-edge']);
  assert.deepEqual(rules(eml({ subject: subj('طلبك جاهز!') })), ['subject-bidi-edge']);
  assert.deepEqual(rules(eml({ subject: subj('Your order is ready!') })), []);
});

test('missing-text-part', () => {
  assert.deepEqual(rules(eml({ text: null })), ['missing-text-part']);
});

test('text-html-parity: OTP, amount and link must match', () => {
  const f = checkEml(eml({ text: 'رمز التحقق: 111222' }));
  assert.deepEqual(f.map((x) => x.rule), ['text-html-parity', 'text-html-parity']);
  assert.match(f[0].message, /482917/);
  // Arabic-Indic vs Western digits and spacing count as the same value.
  assert.deepEqual(rules(eml({ text: 'رمز التحقق: ٤٨٢ ٩١٧' })), []);
  const html = '<html dir="rtl" lang="ar"><body><p>ادفع <bdi>SAR 120</bdi> <a href="https://pay.example.com/i/9">هنا</a></p></body></html>';
  assert.deepEqual(rules(eml({ html, text: 'ادفع SAR 120 هنا: https://pay.example.com/i/9' })), []);
  assert.deepEqual(rules(eml({ html, text: 'ادفع SAR 120 هنا' })), ['text-html-parity']);
});

test('HTML rules run on the HTML part with file line numbers', () => {
  const html = '<html dir="rtl" lang="ar"><body>\n<p>رمز التحقق: 482917</p></body></html>';
  const f = checkEml(eml({ html }));
  assert.deepEqual(f.map((x) => x.rule), ['unisolated-token']);
  assert.equal(f[0].line, 17);
  const fb = checkEml(eml({ html, htmlEnc: 'base64' }));
  assert.equal(fb[0].line, 16);
});

test('parity sees through entities that split text (&nbsp;, &amp;)', () => {
  const html = '<html dir="rtl" lang="ar"><body><p>المجموع <bdi>SAR&nbsp;100</bdi> <bdi>https://example.com/o?a=1&amp;b=2</bdi></p></body></html>';
  const f = checkEml(eml({ text: 'المجموع SAR 100 https://example.com/o?a=1&b=2', html }));
  assert.deepEqual(f.filter((x) => x.rule === 'text-html-parity'), []);
});
