// Small MIME parser (Node built-ins only) plus the .eml rules.
import { Parser } from 'htmlparser2';
import { checkHtml, lineIndex } from './html.js';
import { extractTokens, hasArabic, normalizeToken } from './tokens.js';

function decodeBytes(buf, charset) {
  try {
    return new TextDecoder(charset || 'utf-8').decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

const hexByte = (m, h) => String.fromCharCode(parseInt(h, 16));

// Raw strings below are "binary": one char per byte (latin1), so offsets are byte offsets.
export function decodeHeader(value) {
  const joined = value.replace(/(\?=)\s+(?==\?)/g, '$1');
  return joined.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (all, cs, enc, data) => {
    const buf = enc.toUpperCase() === 'B'
      ? Buffer.from(data, 'base64')
      : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, hexByte), 'latin1');
    return decodeBytes(buf, cs);
  });
}

function parseHeaders(block) {
  const headers = Object.create(null);
  for (const line of block.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    if (!(name in headers)) headers[name] = line.slice(i + 1).trim();
  }
  return headers;
}

function parseContentType(value) {
  const [type, ...rest] = (value || 'text/plain').split(';');
  const params = Object.create(null);
  for (const m of (';' + rest.join(';')).matchAll(/;\s*([^=;\s]+)\s*=\s*(?:\x22([^\x22]*)\x22|([^;\s]*))/g)) {
    params[m[1].toLowerCase()] = m[2] ?? m[3];
  }
  return { type: type.trim().toLowerCase() || 'text/plain', params };
}

function decodeBody(bin, cte) {
  if (cte === 'base64') return Buffer.from(bin.replace(/\s+/g, ''), 'base64');
  if (cte === 'quoted-printable') {
    return Buffer.from(bin.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, hexByte), 'latin1');
  }
  return Buffer.from(bin, 'latin1');
}

function parsePart(src, start, end, leaves) {
  const sub = src.slice(start, end);
  let headerText = '';
  let bodyStart = start;
  const lead = /^\r?\n/.exec(sub);
  if (lead) {
    bodyStart = start + lead[0].length;
  } else {
    const m = /\r?\n\r?\n/.exec(sub);
    headerText = m ? sub.slice(0, m.index) : sub;
    bodyStart = m ? start + m.index + m[0].length : end;
  }
  const headers = parseHeaders(headerText);
  const ct = parseContentType(headers['content-type']);
  if (ct.type.startsWith('multipart/') && ct.params.boundary) {
    const delim = '--' + ct.params.boundary;
    let pos = bodyStart;
    let partStart = -1;
    while (pos < end) {
      const idx = src.indexOf(delim, pos);
      if (idx < 0 || idx >= end) break;
      if (idx !== bodyStart && src[idx - 1] !== '\n') {
        pos = idx + 1;
        continue;
      }
      if (partStart >= 0) parsePart(src, partStart, src[idx - 2] === '\r' ? idx - 2 : idx - 1, leaves);
      if (src.startsWith('--', idx + delim.length)) {
        partStart = -1;
        break;
      }
      const nl = src.indexOf('\n', idx);
      partStart = nl < 0 ? end : nl + 1;
      pos = partStart;
    }
    if (partStart >= 0) parsePart(src, partStart, end, leaves);
    return headers;
  }
  if (/^attachment/i.test(headers['content-disposition'] || '')) return headers;
  const cte = (headers['content-transfer-encoding'] || '7bit').toLowerCase();
  leaves.push({
    type: ct.type,
    charset: ct.params.charset ? ct.params.charset.toLowerCase() : null,
    cte,
    bodyStart,
    text: decodeBytes(decodeBody(src.slice(bodyStart, end), cte), ct.params.charset),
  });
  return headers;
}

// input: Buffer (raw file bytes) or a JS string (encoded as UTF-8).
export function parseEml(input) {
  const src = (Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8')).toString('latin1');
  const lineOf = lineIndex(src);
  const leaves = [];
  const headers = parsePart(src, 0, src.length, leaves);
  for (const p of leaves) p.bodyLine = lineOf(p.bodyStart);
  const rawSubject = headers.subject ?? '';
  const m = /^subject:/im.exec(src);
  return {
    rawSubject,
    subject: decodeHeader(decodeBytes(Buffer.from(rawSubject, 'latin1'), 'utf-8')),
    subjectLine: m ? lineOf(m.index) : 1,
    parts: leaves,
  };
}

const PARITY = new Set(['otp', 'price', 'url', 'order']);
const SKIP = /^(head|style|script|title)$/;
const q = (s) => `“${s}”`;

function tokenSet(text) {
  const out = new Map();
  for (const t of extractTokens(text)) if (PARITY.has(t.kind)) out.set(normalizeToken(t), t.value);
  return out;
}

function htmlTokens(html) {
  const chunks = [];
  let skip = 0;
  let inText = false; // htmlparser2 reports entities as separate text events; keep "a&amp;b" one chunk
  const p = new Parser({
    onopentag(tag, a) {
      inText = false;
      if (SKIP.test(tag)) skip++;
      if (a.href && /^https?:/i.test(a.href)) chunks.push(a.href);
    },
    ontext(t) {
      if (skip) return;
      if (inText) chunks[chunks.length - 1] += t;
      else chunks.push(t);
      inText = true;
    },
    onclosetag(tag) { inText = false; if (SKIP.test(tag)) skip--; },
  }, { decodeEntities: true });
  p.write(html);
  p.end();
  return tokenSet(chunks.join(' '));
}

function subjectRules(mail, add) {
  if (/[^\x00-\x7F]/.test(mail.rawSubject)) {
    add(mail.subjectLine, 'error', 'subject-not-encoded',
      'Subject has raw 8-bit text; encode it as an RFC 2047 encoded-word (=?UTF-8?B?...?=)');
  }
  const s = mail.subject.trim();
  if (!hasArabic(s)) return;
  if (/^[A-Za-z0-9٠-٩#+$]/.test(s)) {
    add(mail.subjectLine, 'warning', 'subject-bidi-edge',
      `Arabic subject starts with a Latin/number token ${q(s.split(/\s/)[0])}; inbox lists show it at the wrong edge`);
  } else if (/[.!?:;,،؛؟)\]-]$/.test(s)) {
    add(mail.subjectLine, 'warning', 'subject-bidi-edge',
      `Arabic subject ends with punctuation ${q(s.at(-1))}; it jumps to the wrong side in LTR inbox lists`);
  }
}

export function checkEml(input) {
  const mail = parseEml(input);
  const findings = [];
  const add = (line, severity, rule, message) => findings.push({ line, severity, rule, message });
  subjectRules(mail, add);

  const textParts = mail.parts.filter((p) => p.type.startsWith('text/'));
  for (const p of textParts) {
    if (p.charset === 'utf-8' || p.charset === 'utf8') continue;
    add(p.bodyLine, 'error', 'eml-charset',
      `${p.type} part ${p.charset ? 'declares charset ' + p.charset : 'has no charset'}; use charset=utf-8`);
  }
  const plain = textParts.find((p) => p.type === 'text/plain');
  const html = textParts.find((p) => p.type === 'text/html');
  if (!plain) add(1, 'error', 'missing-text-part', 'No text/plain part; many clients and previews show only plain text');

  if (html) {
    // Base64 bodies have no usable line mapping, so those findings point at the part start.
    for (const f of checkHtml(html.text)) {
      findings.push({ ...f, line: html.cte === 'base64' ? html.bodyLine : html.bodyLine + f.line - 1 });
    }
  }
  if (plain && html) {
    const inHtml = htmlTokens(html.text);
    const inText = tokenSet(plain.text);
    for (const [k, v] of inHtml) {
      if (!inText.has(k)) add(plain.bodyLine, 'error', 'text-html-parity', `${q(v)} is in the HTML part but not in the plain-text part`);
    }
    for (const [k, v] of inText) {
      if (!inHtml.has(k)) add(plain.bodyLine, 'error', 'text-html-parity', `${q(v)} is in the plain-text part but not in the HTML part`);
    }
  }
  return findings;
}
