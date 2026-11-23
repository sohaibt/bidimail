// Tokens that reorder or break when they sit unisolated inside Arabic (RTL) text.

const D = '[0-9٠-٩۰-۹]';
const DN = `[0-9٠-٩۰-۹.,٫٬]`;
const CUR = '(?:SAR|AED|EGP)';

// Order matters: earlier kinds claim their span first, later kinds skip overlaps.
const PATTERNS = [
  ['placeholder', /\{\{[^{}]*\}\}/g], // template slots are not content; claimed first, then dropped
  ['url', /(?:https?:\/\/|www\.)[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]+/g],
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g],
  ['price', new RegExp(`${CUR}\\s?${D}${DN}*|${D}${DN}*\\s?${CUR}`, 'g')],
  ['phone', new RegExp(`\\+${D}[0-9٠-٩۰-۹ -]{6,}${D}|(?<!${D})${D}{2,4}[ -]${D}{3,4}[ -]${D}{3,4}(?!${D})`, 'g')],
  ['order', new RegExp(`#${D}{3,}|\\b[A-Z][A-Z0-9]+-[A-Z0-9٠-٩-]*${D}[A-Z0-9٠-٩-]*`, 'g')],
  // ponytail: OTP = 6 digits or 3-4+3-4 split; bare 4-digit codes are skipped so years are not flagged.
  ['otp', new RegExp(`(?<!${D})(?:${D}{3,4}[ -]${D}{3,4}|${D}{6})(?!${D})`, 'g')],
  ['latin', /[A-Za-z][A-Za-z0-9'’&.+-]*(?: +[A-Za-z][A-Za-z0-9'’&.+-]*)*/g],
];

const TRAIL = /[.,;:!?)\]}،؛؟-]+$/;

export const ARABIC_LETTER = /(?=\p{Script=Arabic})\p{L}/u;
export const hasArabic = (s) => ARABIC_LETTER.test(s);

export function extractTokens(text) {
  const taken = [];
  for (const [kind, re] of PATTERNS) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const value = m[0].replace(TRAIL, '').replace(/\s+$/, '');
      if (!value) continue;
      const start = m.index;
      const end = start + value.length;
      if (taken.some((t) => start < t.end && end > t.start)) continue;
      taken.push({ kind, value, start, end });
    }
  }
  return taken.filter((t) => t.kind !== 'placeholder').sort((a, b) => a.start - b.start);
}

// Normalized form used to compare tokens across the HTML and plain-text parts.
export function normalizeToken(t) {
  let v = t.value.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6F0))
    .replace(/٫/g, '.').replace(/٬/g, ',');
  if (t.kind === 'url') v = v.replace(/\/$/, '');
  else v = v.replace(/[\s-]/g, '');
  return `${t.kind}:${v}`;
}
