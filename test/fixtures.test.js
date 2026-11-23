import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROFILES, applyFixtures, valueFor } from '../src/fixtures.js';
import { checkHtml } from '../src/html.js';

const msa = PROFILES.find((p) => p.id === 'msa');
const gulf = PROFILES.find((p) => p.id === 'gulf');

test('profiles cover MSA, Gulf and Egyptian', () => {
  assert.deepEqual(PROFILES.map((p) => p.id), ['msa', 'gulf', 'egyptian']);
});

test('placeholder names map to realistic values', () => {
  assert.equal(valueFor('otp', msa), '482917');
  assert.equal(valueFor('verification_code', gulf), '٤٨٢٩١٧');
  assert.match(valueFor('order_id', msa), /^ORD-/);
  assert.match(valueFor('total', msa), /^SAR /);
  assert.match(valueFor('amount', gulf), /^AED /);
  assert.match(valueFor('customer.firstName', msa), /\p{Script=Arabic}/u);
  assert.equal(valueFor('something_else', msa), 'قيمة تجريبية');
});

test('applyFixtures swaps {{ placeholders }} and leaves other text alone', () => {
  assert.equal(applyFixtures('رمزك {{ otp }} يا {{name}}', msa), 'رمزك 482917 يا محمد عبد الله');
  assert.equal(applyFixtures('no placeholders', msa), 'no placeholders');
});

test('fixtures expose template bugs the raw template hides', () => {
  const tpl = '<html dir="rtl" lang="ar"><body><p>رمزك {{otp}} صالح</p></body></html>';
  assert.deepEqual(checkHtml(tpl), []);
  assert.deepEqual(checkHtml(applyFixtures(tpl, msa)).map((f) => f.rule), ['unisolated-token']);
});
