import { Parser } from 'htmlparser2';
import { extractTokens, hasArabic } from './tokens.js';

const BLOCK = new Set(('address article aside blockquote body caption center dd div dl dt figcaption figure footer form '
  + 'h1 h2 h3 h4 h5 h6 header hr html li main nav ol p pre section table tbody td tfoot th thead tr ul').split(' '));
const SKIP = new Set(['head', 'style', 'script', 'title', 'template']);
const MARKS = /[‎‏؜⁦-⁩]/;
const GAP = '￼'; // stands in for an isolated child so tokens never join across it

export function parseStyle(style = '') {
  const out = {};
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    out[decl.slice(0, i).trim().toLowerCase()] = decl.slice(i + 1).replace(/!important/i, '').trim().toLowerCase();
  }
  return out;
}

export function lineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  return (pos) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

function ownDir(attribs, style) {
  const d = (attribs.dir || '').trim().toLowerCase();
  if (d === 'rtl' || d === 'ltr' || d === 'auto') return d;
  if (style.direction === 'rtl' || style.direction === 'ltr') return style.direction;
  return null;
}

const isIsolate = (tag, attribs, style) => tag === 'bdi' || attribs.dir !== undefined
  || /^(isolate|isolate-override|plaintext)$/.test(style['unicode-bidi'] || '');

// Walks the HTML once and returns findings: { line, severity, rule, message, kind? }.
export function checkHtml(html) {
  const lineOf = lineIndex(html);
  const findings = [];
  const add = (line, severity, rule, message, extra = {}) => findings.push({ line, severity, rule, message, ...extra });
  const root = { tag: '#root', dir: null, lang: '', chain: [], skip: 0, group: newGroup(null) };
  const stack = [root];
  let rtlRootReported = false, langReported = false;
  let parser;

  function newGroup(dir) { return { dir, text: '', chunks: [] }; }

  function closeGroup(group) {
    if (group.dir === 'ltr' || !hasArabic(group.text)) return;
    for (const t of extractTokens(group.text)) {
      const before = group.text[t.start - 1] || '';
      const after = group.text[t.end] || '';
      if (MARKS.test(before) || MARKS.test(after)) continue;
      const chunk = group.chunks.findLast((c) => c.offset <= t.start);
      const line = lineOf(chunk.src) + (chunk.text.slice(0, t.start - chunk.offset).match(/\n/g) || []).length;
      add(line, t.kind === 'latin' ? 'warning' : 'error', 'unisolated-token',
        `Unisolated ${t.kind} "${t.value}" in Arabic text: wrap it in <bdi> or dir="ltr", or add &lrm; marks`,
        { kind: t.kind });
    }
  }

  parser = new Parser({
    onopentag(tag, attribs) {
      const parent = stack.at(-1);
      const style = parseStyle(attribs.style);
      const own = ownDir(attribs, style);
      const dir = own || parent.dir;
      const lang = attribs.lang !== undefined ? attribs.lang.trim().toLowerCase() : parent.lang;
      const line = lineOf(parser.startIndex);
      const block = BLOCK.has(tag);
      let chain = parent.chain;
      if (block && (own === 'rtl' || own === 'ltr') && chain.at(-1) !== own) {
        if (own === 'ltr' && chain.at(-1) === 'rtl' && chain.includes('ltr')) {
          add(line, 'error', 'nested-ltr-rtl-ltr',
            `<${tag} dir="ltr"> sits inside RTL inside LTR; Outlook mangles this nesting. Flatten it or isolate inline with <bdi>`);
        }
        chain = [...chain, own];
      }
      if (dir === 'rtl' && (style['text-align'] === 'left' || style.float === 'left'
        || (attribs.align || '').toLowerCase() === 'left')) {
        const what = style['text-align'] === 'left' ? 'text-align:left' : style.float === 'left' ? 'float:left' : 'align="left"';
        add(line, 'error', 'ltr-align-in-rtl', `<${tag}> has hard-coded ${what} inside an RTL block; use right/start`);
      }
      const opensGroup = block || isIsolate(tag, attribs, style);
      stack.push({
        tag, dir, lang, chain,
        skip: parent.skip + (SKIP.has(tag) ? 1 : 0),
        group: opensGroup ? newGroup(dir) : parent.group,
        opensGroup,
      });
    },
    ontext(text) {
      const el = stack.at(-1);
      if (el.skip || !text.trim()) {
        if (!el.skip) el.group.text += text;
        return;
      }
      el.group.chunks.push({ offset: el.group.text.length, src: parser.startIndex, text });
      el.group.text += text;
      if (!hasArabic(text)) return;
      const line = lineOf(parser.startIndex) + ((text.slice(0, text.search(/\S/)).match(/\n/g)) || []).length;
      if (!el.dir && !rtlRootReported) {
        rtlRootReported = true;
        add(line, 'error', 'missing-rtl-root', 'Arabic text has no dir="rtl" ancestor; set dir="rtl" on html, body or the root table');
      }
      if (!el.lang.startsWith('ar') && el.dir !== 'ltr' && !langReported) {
        langReported = true;
        add(line, 'warning', 'missing-lang-ar', 'Arabic text has no lang="ar" ancestor; screen readers and fonts pick the wrong language');
      }
    },
    onclosetag() {
      if (stack.length === 1) return;
      const el = stack.pop();
      if (el.opensGroup) {
        closeGroup(el.group);
        stack.at(-1).group.text += GAP;
      }
    },
  }, { decodeEntities: true });
  parser.write(html);
  parser.end();
  closeGroup(root.group);
  return findings.sort((a, b) => a.line - b.line);
}
