import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkHtml } from './html.js';
import { checkEml, parseEml } from './eml.js';
import { PROFILES, applyFixtures } from './fixtures.js';
import { applyConfig, ConfigError, loadConfig } from './config.js';
import { fixHtml } from './fix.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const USAGE = `Usage: bidimail check <files or globs...> [options]

Checks .html and .eml email files for broken Arabic / mixed-direction (bidi) text.

Options:
  --json             machine-readable output
  --format <fmt>     text (default), json or github (workflow annotations)
  --fixtures         swap {{placeholders}} for realistic Arabic values before checking
  --config <path>    load rule severities from a JSON file (default: .bidimailrc.json)
  --fix              rewrite .html/.htm files with safe bidi fixes
  -h, --help         show this help
  -v, --version      show the version

Exit codes: 0 no errors, 1 errors found, 2 usage or file problem.`;

export function checkFile(file, { cwd = process.cwd(), fixtures = false, config } = {}) {
  const ext = path.extname(file).toLowerCase();
  const eml = ext === '.eml';
  // .eml is read as raw bytes (latin1 keeps one char per byte); fixtures are UTF-8 encoded to match.
  const raw = readFileSync(path.resolve(cwd, file), eml ? 'latin1' : 'utf8');
  const check = (text) => (eml ? checkEml(Buffer.from(text, 'latin1')) : checkHtml(text));
  const finish = (findings) => applyConfig(findings, config).map((f) => ({ file, ...f }));
  if (!fixtures) return finish(check(raw));
  const seen = new Set();
  const out = [];
  const subject8bit = eml && /[^\x00-\x7F]/.test(parseEml(Buffer.from(raw, 'latin1')).rawSubject);
  for (const profile of PROFILES) {
    const subst = eml
      ? applyFixtures(raw, Object.fromEntries(Object.entries(profile).map(([k, v]) => [k, Buffer.from(v, 'utf8').toString('latin1')])))
      : applyFixtures(raw, profile);
    for (const f of check(subst)) {
      if (f.rule === 'subject-not-encoded' && !subject8bit) continue;
      const key = `${f.line}|${f.rule}|${f.kind || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...f, message: `[fixture:${profile.id}] ${f.message}` });
    }
  }
  return finish(out);
}

const EMAIL = /\.(html?|eml)$/i;
const HTML = /\.html?$/i;

function expand(args, cwd) {
  const files = [];
  for (const a of args) {
    if (/[*?[{]/.test(a)) files.push(...globSync(a, { cwd }).filter((f) => EMAIL.test(f)).sort());
    else files.push(a);
  }
  return [...new Set(files)];
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ghEscape = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const ghProp = (s) => ghEscape(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

export function format(findings, nFiles, fmt) {
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.length - errors;
  if (fmt === 'json') return JSON.stringify({ files: nFiles, errors, warnings, findings }, null, 2) + '\n';
  const summary = findings.length
    ? `${plural(errors, 'error')}, ${plural(warnings, 'warning')} in ${plural(nFiles, 'file')}`
    : `No bidi problems in ${plural(nFiles, 'file')}`;
  if (fmt === 'github') {
    return findings.map((f) => `::${f.severity} file=${ghProp(f.file)},line=${f.line},title=${ghProp('bidimail ' + f.rule)}::${ghEscape(f.message)}`)
      .concat(`bidimail: ${summary}`).join('\n') + '\n';
  }
  return findings.map((f) => `${f.file}:${f.line}  ${f.severity.padEnd(7)}  ${f.rule.padEnd(20)}  ${f.message}`)
    .concat(summary).join('\n') + '\n';
}

// Returns { code, out } instead of exiting, so tests and the bin share one path.
export function run(argv, { cwd = process.cwd() } = {}) {
  const fail = (msg) => ({ code: 2, out: `bidimail: ${msg}\n\n${USAGE}\n` });
  if (argv.includes('-h') || argv.includes('--help')) return { code: 0, out: USAGE + '\n' };
  if (argv.includes('-v') || argv.includes('--version')) return { code: 0, out: pkg.version + '\n' };
  const [cmd, ...rest] = argv;
  if (cmd !== 'check') return fail(cmd ? `unknown command: ${cmd}` : 'missing command');
  let fmt = 'text';
  let fixtures = false;
  let fix = false;
  let configPath;
  const args = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--json') fmt = 'json';
    else if (a === '--fixtures') fixtures = true;
    else if (a === '--fix') fix = true;
    else if (a === '--format') fmt = rest[++i];
    else if (a.startsWith('--format=')) fmt = a.slice(9);
    else if (a === '--config') {
      configPath = rest[++i];
      if (!configPath || configPath.startsWith('-')) return fail('missing --config path');
    } else if (a.startsWith('--config=')) {
      configPath = a.slice(9);
      if (!configPath) return fail('missing --config path');
    }
    else if (a.startsWith('-')) return fail(`unknown option: ${a}`);
    else args.push(a);
  }
  if (fix && fixtures) return fail('--fix cannot be combined with --fixtures');
  if (!['text', 'json', 'github'].includes(fmt)) return fail(`unknown format: ${fmt}`);
  let config;
  try {
    config = loadConfig({ cwd, path: configPath });
  } catch (error) {
    return fail(error instanceof ConfigError ? error.message : String(error));
  }
  const files = expand(args, cwd);
  if (!files.length) return fail(args.length ? `no files match: ${args.join(' ')}` : 'no files given');
  for (const f of files) {
    if (!existsSync(path.resolve(cwd, f))) return fail(`file not found: ${f}`);
    if (!EMAIL.test(f)) return fail(`unsupported file type (want .html, .htm or .eml): ${f}`);
  }
  if (fix) {
    for (const f of files) {
      if (!HTML.test(f)) continue;
      const abs = path.resolve(cwd, f);
      const raw = readFileSync(abs, 'utf8');
      const result = fixHtml(raw, { rules: config.rules });
      if (result.changed) writeFileSync(abs, result.html);
    }
  }
  const findings = files.flatMap((f) => checkFile(f, { cwd, fixtures, config }).sort((a, b) => a.line - b.line));
  return { code: findings.some((f) => f.severity === 'error') ? 1 : 0, out: format(findings, files.length, fmt) };
}
