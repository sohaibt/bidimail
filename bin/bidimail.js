#!/usr/bin/env node
import { run } from '../src/cli.js';

const { code, out } = run(process.argv.slice(2));
(code === 2 ? process.stderr : process.stdout).write(out);
process.exitCode = code;
