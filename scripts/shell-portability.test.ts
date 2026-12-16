import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The bash that macOS ships is 3.2. It reports an unknown builtin and runs on,
// so a gate that uses one passes everything there.
const BASH_4 =
  /\b(?:declare|local|typeset)(?:\s+-[a-zA-Z]+)*\s+-[a-zA-Z]*[An]|\b(?:mapfile|readarray|coproc)\b|\$\{\w+(?:,,?|\^\^?)\}/;

describe('shell scripts', () => {
  it.each([
    'declare -A entries=()',
    'declare  -A entries=()',
    'declare -r -A entries=()',
    'local -rn ref=entries',
    'local -r -n ref=entries',
    'echo "${name,,}"',
  ])('the pattern finds %s', (line) => {
    expect(line).toMatch(BASH_4);
  });

  it.each(['declare -r MAX=4', 'local -a files=()', 'local name=-A'])(
    'the pattern takes %s',
    (line) => {
      expect(line).not.toMatch(BASH_4);
    }
  );

  const scripts = readdirSync(import.meta.dirname).filter((file) => file.endsWith('.sh'));

  it.each(scripts)('%s runs on bash 3.2', (file) => {
    const code = readFileSync(join(import.meta.dirname, file), 'utf8').replace(/^\s*#.*$/gm, '');
    expect(code).not.toMatch(BASH_4);
  });
});
