import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DIAGRAMS } from './diagrams';

const DIR = 'apps/docs/diagrams';

describe('docs diagrams', () => {
  it('match the Gridfinity constants they are drawn from', () => {
    for (const [id, draw] of Object.entries(DIAGRAMS)) {
      expect(readFileSync(`${DIR}/${id}.svg`, 'utf8'), `run pnpm run docs:diagrams`).toBe(draw());
    }
  });

  it('are all drawn by the script', () => {
    const drawn = Object.keys(DIAGRAMS).map((id) => `${id}.svg`);
    expect(
      readdirSync(DIR)
        .filter((f) => f.endsWith('.svg'))
        .sort()
    ).toEqual(drawn.sort());
  });
});
