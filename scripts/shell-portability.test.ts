import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The bash that macOS ships is 3.2. It reports an unknown builtin and runs on,
// so a gate that uses one passes everything there.
const BASH_4 =
  /\b(?:declare|local|typeset) -[a-zA-Z]*[An]|\b(?:mapfile|readarray|coproc)\b|\$\{\w+(?:,,?|\^\^?)\}/;

describe('shell scripts', () => {
  const scripts = readdirSync(import.meta.dirname).filter((file) => file.endsWith('.sh'));

  it.each(scripts)('%s runs on bash 3.2', (file) => {
    const code = readFileSync(join(import.meta.dirname, file), 'utf8').replace(/^\s*#.*$/gm, '');
    expect(code).not.toMatch(BASH_4);
  });
});
