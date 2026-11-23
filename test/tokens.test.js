import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractTokens, hasArabic } from '../src/tokens.js';

const kinds = (s) => extractTokens(s).map((t) => `${t.kind}:${t.value}`);

test('hasArabic detects Arabic letters, not Arabic-Indic digits alone', () => {
  assert.equal(hasArabic('مرحبا'), true);
  assert.equal(hasArabic('٤٨٢٩١٧'), false);
  assert.equal(hasArabic('hello'), false);
});

test('finds OTPs in Western and Arabic-Indic digits', () => {
  assert.deepEqual(kinds('رمز التحقق 482917 صالح'), ['otp:482917']);
  assert.deepEqual(kinds('رمز التحقق ٤٨٢٩١٧'), ['otp:٤٨٢٩١٧']);
  assert.deepEqual(kinds('الرمز 739 105'), ['otp:739 105']);
});

test('does not treat a year as an OTP', () => {
  assert.deepEqual(kinds('عام 2026 سعيد'), []);
});

test('finds prices with SAR/AED/EGP on either side', () => {
  assert.deepEqual(kinds('المبلغ SAR 1,250.00 فقط'), ['price:SAR 1,250.00']);
  assert.deepEqual(kinds('المبلغ 349.50 AED.'), ['price:349.50 AED']);
  assert.deepEqual(kinds('السعر EGP ٧٩٩'), ['price:EGP ٧٩٩']);
});

test('finds URLs without swallowing trailing punctuation or Arabic', () => {
  assert.deepEqual(kinds('زر https://example.com/o/42. شكرا'), ['url:https://example.com/o/42']);
  assert.deepEqual(kinds('زر www.example.comالآن'), ['url:www.example.com']);
});

test('finds emails, phones, order IDs and Latin words', () => {
  assert.deepEqual(kinds('راسلنا support@example.com'), ['email:support@example.com']);
  assert.deepEqual(kinds('اتصل +966 50 123 4567'), ['phone:+966 50 123 4567']);
  assert.deepEqual(kinds('طلبك ORD-2026-0042 جاهز'), ['order:ORD-2026-0042']);
  assert.deepEqual(kinds('طلبك #100234 جاهز'), ['order:#100234']);
  assert.deepEqual(kinds('اشتراك Pro Plan مفعل'), ['latin:Pro Plan']);
});

test('token offsets point into the string', () => {
  const s = 'رمز 482917';
  const [t] = extractTokens(s);
  assert.equal(s.slice(t.start, t.end), '482917');
});
