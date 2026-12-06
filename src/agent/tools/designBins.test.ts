import { describe, expect, it } from 'vitest';
import { DESIGN_BINS_MAX, designBinsData, designBinsInput } from '../contract/designBins';
import { runDesignBin } from './designBin';
import { runDesignBins } from './designBins';

const context = { origin: 'https://example.test' };
const good = { name: 'Screws', set: [{ path: 'width', value: 3 }] };
const bad = { name: 'Broken', set: [{ path: 'width', value: 999 }] };
const run = (designs: unknown[]) => runDesignBins(designBinsInput.parse({ designs }), context);

describe('runDesignBins', () => {
  it('gives each design the result that design_bin gives it', async () => {
    const batch = await run([good, { name: 'Tall', set: [{ path: 'height', value: 6 }] }]);
    const alone = await runDesignBin(
      designBinsInput.parse({ designs: [good] }).designs[0],
      context
    );
    expect(batch.isError).toBe(false);
    const data = designBinsData.parse(batch.data);
    expect(data.results.map((result) => result.name)).toEqual(['Screws', 'Tall']);
    expect(data.results[0].design).toEqual(alone.data);
    expect(data.results[0].refusal).toBeNull();
    expect(data.results[1].design?.size.height).toBe(6);
    expect(batch.drawings).toHaveLength(2);
    expect(batch.content).toContain('Design 1 of 2, "Screws":');
    expect(batch.content).toContain(alone.content);
  });

  it('makes the other designs when the tool refuses one', async () => {
    const refusedAlone = await runDesignBin(
      designBinsInput.parse({ designs: [bad] }).designs[0],
      context
    );
    expect(refusedAlone.isError).toBe(true);
    const batch = await run([bad, good]);
    expect(batch.isError).toBe(false);
    expect(batch.data?.results[0]).toEqual({
      name: 'Broken',
      design: null,
      refusal: refusedAlone.content,
    });
    expect(batch.data?.results[1].design).not.toBeNull();
    expect(batch.drawings).toHaveLength(1);
    expect(batch.content).toContain('Design 1 of 2, "Broken", refused:');
  });

  it('is an error when the tool refuses every design', async () => {
    const batch = await run([bad, bad]);
    expect(batch.isError).toBe(true);
    expect(batch.data).toBeUndefined();
    expect(batch.content).toContain('Design 2 of 2, "Broken", refused:');
  });

  it('takes 1 to 8 designs', () => {
    const many = (count: number) =>
      designBinsInput.safeParse({ designs: Array.from({ length: count }, () => good) }).success;
    expect(many(0)).toBe(false);
    expect(many(DESIGN_BINS_MAX)).toBe(true);
    expect(many(DESIGN_BINS_MAX + 1)).toBe(false);
  });
});
