import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const KNOWN_RULES = [
  'missing-rtl-root',
  'missing-lang-ar',
  'ltr-align-in-rtl',
  'nested-ltr-rtl-ltr',
  'unisolated-token',
  'eml-charset',
  'subject-not-encoded',
  'subject-bidi-edge',
  'missing-text-part',
  'text-html-parity',
];

const SEVERITIES = new Set(['off', 'warn', 'warning', 'error']);

export class ConfigError extends Error {}

function normalizeSeverity(value) {
  return value === 'warn' ? 'warning' : value;
}

export function validateConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError('config must be a JSON object');
  }
  const rules = raw.rules;
  if (rules === undefined) return { rules: {} };
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    throw new ConfigError('config.rules must be an object');
  }
  const out = {};
  for (const [name, severity] of Object.entries(rules)) {
    if (!KNOWN_RULES.includes(name)) throw new ConfigError(`unknown rule: ${name}`);
    if (!SEVERITIES.has(severity)) throw new ConfigError(`invalid severity for ${name}: ${severity}`);
    out[name] = normalizeSeverity(severity);
  }
  return { rules: out };
}

export function loadConfig({ cwd = process.cwd(), path: configPath } = {}) {
  const explicit = Boolean(configPath);
  const file = explicit ? path.resolve(cwd, configPath) : path.resolve(cwd, '.bidimailrc.json');
  if (!existsSync(file)) {
    if (explicit) throw new ConfigError(`config file not found: ${configPath}`);
    return { rules: {} };
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new ConfigError(`invalid JSON in ${explicit ? configPath : '.bidimailrc.json'}`);
  }
  return validateConfig(parsed);
}

export function applyConfig(findings, config = { rules: {} }) {
  const rules = config.rules || {};
  const out = [];
  for (const finding of findings) {
    const override = rules[finding.rule];
    if (override === 'off') continue;
    out.push(override ? { ...finding, severity: override } : finding);
  }
  return out;
}
