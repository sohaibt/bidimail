import { Parser } from 'htmlparser2';
import { extractTokens, hasArabic } from './tokens.js';
import { checkHtml, parseStyle } from './html.js';

const BLOCK = new Set(('address article aside blockquote body caption center dd div dl dt figcaption figure footer form '
  + 'h1 h2 h3 h4 h5 h6 header hr html li main nav ol p pre section table tbody td tfoot th thead tr ul').split(' '));
const SKIP = new Set(['head', 'style', 'script', 'title', 'template']);
const MARKS = /[‎‏؜⁦-⁩]/;
const GAP = '￼';

function ownDir(attribs, style) {
  const d = (attribs.dir || '').trim().toLowerCase();
  if (d === 'rtl' || d === 'ltr' || d === 'auto') return d;
  if (style.direction === 'rtl' || style.direction === 'ltr') return style.direction;
  return null;
}

const isIsolate = (tag, attribs, style) => tag === 'bdi' || attribs.dir !== undefined
  || /^(isolate|isolate-override|plaintext)$/.test(style['unicode-bidi'] || '');

function ruleOff(rules, name) {
  return rules?.[name] === 'off';
}

function collectTokenFixes(html) {
  const replacements = [];
  const root = { tag: '#root', dir: null, skip: 0, group: newGroup(null) };
  const stack = [root];
  let parser;

  function newGroup(dir) { return { dir, text: '', chunks: [] }; }

  function closeGroup(group) {
    if (group.dir === 'ltr' || !hasArabic(group.text)) return;
    for (const t of extractTokens(group.text)) {
      const before = group.text[t.start - 1] || '';
      const after = group.text[t.end] || '';
      if (MARKS.test(before) || MARKS.test(after)) continue;
      const chunk = group.chunks.findLast((c) => c.offset <= t.start);
      if (!chunk || !chunk.rawMatches) continue;
      const local = t.start - chunk.offset;
      if (local < 0 || local + t.value.length > chunk.text.length) continue;
      const start = chunk.src + local;
      const end = start + t.value.length;
      if (html.slice(start, end) !== t.value) continue;
      replacements.push({ start, end, value: t.value });
    }
  }

  parser = new Parser({
    onopentag(tag, attribs) {
      const parent = stack.at(-1);
      const style = parseStyle(attribs.style);
      const own = ownDir(attribs, style);
      const dir = own || parent.dir;
      const block = BLOCK.has(tag);
      const opensGroup = block || isIsolate(tag, attribs, style);
      stack.push({
        tag, dir,
        skip: parent.skip + (SKIP.has(tag) ? 1 : 0),
        group: opensGroup ? newGroup(dir) : parent.group,
        opensGroup,
      });
    },
    ontext(text) {
      const el = stack.at(-1);
      if (el.skip) return;
      const raw = html.slice(parser.startIndex, parser.endIndex + 1);
      el.group.chunks.push({
        offset: el.group.text.length,
        src: parser.startIndex,
        text,
        rawMatches: raw === text,
      });
      el.group.text += text;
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
  return replacements;
}

function applyReplacements(html, replacements) {
  const unique = [];
  const seen = new Set();
  for (const item of replacements.sort((a, b) => b.start - a.start)) {
    const key = `${item.start}:${item.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  let out = html;
  for (const item of unique) {
    out = `${out.slice(0, item.start)}<bdi>${item.value}</bdi>${out.slice(item.end)}`;
  }
  return { html: out, count: unique.length };
}

function findOpenTags(html) {
  const first = {};
  let parser;
  parser = new Parser({
    onopentag(tag, attribs) {
      if ((tag === 'html' || tag === 'body' || tag === 'table') && !first[tag]) {
        first[tag] = {
          start: parser.startIndex,
          end: parser.endIndex + 1,
          hasDir: attribs.dir !== undefined,
        };
      }
    },
  });
  parser.write(html);
  parser.end();
  return first;
}

function insertDir(html) {
  const found = findOpenTags(html);
  for (const tag of ['html', 'body', 'table']) {
    const target = found[tag];
    if (!target) continue;
    if (target.hasDir) return { html, changed: false };
    const insertAt = target.start + 1 + tag.length;
    return {
      html: `${html.slice(0, insertAt)} dir="rtl"${html.slice(insertAt)}`,
      changed: true,
      tag,
    };
  }
  return { html, changed: false };
}

export function fixHtml(html, { rules } = {}) {
  const fixes = [];
  let next = html;

  if (!ruleOff(rules, 'unisolated-token')) {
    const wrapped = applyReplacements(next, collectTokenFixes(next));
    if (wrapped.count) {
      next = wrapped.html;
      fixes.push({ rule: 'unisolated-token', count: wrapped.count });
    }
  }

  if (!ruleOff(rules, 'missing-rtl-root') && checkHtml(next).some((f) => f.rule === 'missing-rtl-root')) {
    const dirFix = insertDir(next);
    if (dirFix.changed) {
      next = dirFix.html;
      fixes.push({ rule: 'missing-rtl-root', tag: dirFix.tag });
    }
  }

  return { html: next, changed: next !== html, fixes };
}
