import { describe, expect, it } from 'vitest';
import { deflateSync } from 'fflate';
import { isOk } from '@/core/result';
import { PLAN_LINK_MAX_CHARS, decodePlanLink, encodePlanLink, planLinkUrl } from './planLink';
import type { PlanInput } from './planInput';

function encoded(plan: PlanInput): string {
  const result = encodePlanLink(plan);
  if (!isOk(result)) throw new Error(`plan too large: ${result.error.chars}`);
  return result.value;
}
import { planInput } from './planInput';

const input = planInput.parse({
  title: 'Screw drawer',
  drawer: { width: 15.5, depth: 21, unit: 'in' },
  bins: [{ label: 'M3', width: 1, depth: 1, height: 3, count: 4 }],
});

describe('plan links', () => {
  it('round-trips a plan, placed in zones', async () => {
    const decoded = await decodePlanLink(encoded(input));
    expect(isOk(decoded) && decoded.value).toEqual({ input, arrangement: 'zones' });
    const url = planLinkUrl('https://example.test', input);
    expect(isOk(url) && url.value).toMatch(/^https:\/\/example\.test\/#plan=v4\./);
  });

  // An older app would place these bins another way, so a plan is v4 at least and
  // that app asks to update. An older link keeps the placement of its version.
  it('writes a plan without designs as v4, and places the bins of an older link as its version did', async () => {
    const drawer = planInput.parse({ drawer: { width: 52, depth: 44, unit: 'cm' }, bins: [] });
    const half = planInput.parse({ ...input, halfGrid: true });
    for (const plan of [input, drawer, half]) {
      const link = encoded(plan);
      expect(link).toMatch(/^v4\./);
      for (const [version, arrangement] of [
        [1, 'largest-first'],
        [2, 'largest-first'],
        [3, 'zones-v3'],
      ] as const) {
        const decoded = await decodePlanLink(`v${version}.${link.slice(3)}`);
        expect(isOk(decoded) && decoded.value).toEqual({ input: plan, arrangement });
      }
    }
  });

  // An app before designs in plans reads only up to v4, so it asks to update
  // instead of refusing the field; every other plan still opens there.
  it('writes a plan whose bins name a design as v5, placed in zones', async () => {
    const linked = planInput.parse({
      ...input,
      bins: [{ ...input.bins[0], design: 'design-1' }],
    });
    const link = encoded(linked);
    expect(link).toMatch(/^v5\./);
    const decoded = await decodePlanLink(link);
    expect(isOk(decoded) && decoded.value).toEqual({ input: linked, arrangement: 'zones' });
  });

  it('writes a plan that names a print bed as v6, with designs too', async () => {
    const bedded = planInput.parse({ ...input, bed: { width: 180, unit: 'mm' } });
    const both = planInput.parse({
      ...bedded,
      bins: [{ ...input.bins[0], design: 'design-1' }],
    });
    for (const plan of [bedded, both]) {
      const link = encoded(plan);
      expect(link).toMatch(/^v6\./);
      const decoded = await decodePlanLink(link);
      expect(isOk(decoded) && decoded.value).toEqual({ input: plan, arrangement: 'zones' });
    }
  });

  it('writes a plan with a bin that sets turn as v7, with a bed too', async () => {
    const kept = planInput.parse({ ...input, bins: [{ ...input.bins[0], turn: false }] });
    const bedded = planInput.parse({ ...kept, bed: { width: 180, unit: 'mm' } });
    for (const plan of [kept, bedded]) {
      const link = encoded(plan);
      expect(link).toMatch(/^v7\./);
      const decoded = await decodePlanLink(link);
      expect(isOk(decoded) && decoded.value).toEqual({ input: plan, arrangement: 'zones' });
    }
  });

  it('writes a plan with a bin that sets stackingLip as v8, with turn and a bed too', async () => {
    const lipless = planInput.parse({ ...input, bins: [{ ...input.bins[0], stackingLip: false }] });
    const lipped = planInput.parse({ ...input, bins: [{ ...input.bins[0], stackingLip: true }] });
    for (const plan of [lipless, lipped]) {
      const link = encoded(plan);
      expect(link).toMatch(/^v8\./);
      const decoded = await decodePlanLink(link);
      expect(isOk(decoded) && decoded.value).toEqual({ input: plan, arrangement: 'zones' });
    }
    const bedded = planInput.parse({
      ...input,
      bed: { width: 180, unit: 'mm' },
      bins: [{ ...input.bins[0], stackingLip: false, turn: false }],
    });
    expect(encoded(bedded)).toMatch(/^v8\./);
  });

  it('names a link from a newer app version apart from a damaged one', async () => {
    const newer = await decodePlanLink(`v9.${encoded(input).slice(3)}`);
    expect(!isOk(newer) && newer.error).toEqual({ kind: 'newer-version', version: 9 });
    const damaged = await decodePlanLink('v1.not!base64');
    expect(!isOk(damaged) && damaged.error).toEqual({ kind: 'malformed' });
  });

  it('checks a decoded plan like any input', async () => {
    const tampered = encoded({ ...input, bins: [{ ...input.bins[0], width: 1.25 }] });
    const decoded = await decodePlanLink(tampered);
    expect(!isOk(decoded) && decoded.error.kind).toBe('invalid');
  });

  it('refuses a link that is too long or inflates past the cap', async () => {
    const tooLong = await decodePlanLink(`v1.${'A'.repeat(PLAN_LINK_MAX_CHARS)}`);
    expect(!isOk(tooLong) && tooLong.error).toEqual({ kind: 'malformed' });
    // A link inside the budget that inflates to 4 MB of valid JSON. Past the cap
    // it is refused as damaged; read in full it would fail only the schema.
    const bomb = deflateSync(
      new TextEncoder().encode(`{"title":"${'a'.repeat(4 * 1024 * 1024)}"}`)
    );
    const encoded = btoa(String.fromCharCode(...bomb))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(encoded.length).toBeLessThan(PLAN_LINK_MAX_CHARS);
    const decoded = await decodePlanLink(`v1.${encoded}`);
    expect(!isOk(decoded) && decoded.error).toEqual({ kind: 'malformed' });
  });

  it('refuses to write a link that the decoder would reject', () => {
    const rich = planInput.parse({
      grid: { width: 20, depth: 20 },
      bins: Array.from({ length: 60 }, (_, i) => ({
        label: `Bin ${i + 1}`,
        width: 1,
        depth: 1,
        height: 3,
        items: Array.from(
          { length: 20 },
          (_, k) => `Part ${i}-${k} ${(i * 7919 + k * 104729).toString(36)}`
        ),
      })),
    });
    const result = encodePlanLink(rich);
    expect(!isOk(result) && result.error.kind).toBe('too-large');
  });

  it('keeps a 60-bin plan with labels inside the link budget', () => {
    const big = planInput.parse({
      grid: { width: 20, depth: 20 },
      categories: ['Screws', 'Nuts', 'Washers', 'Tools'],
      bins: Array.from({ length: 60 }, (_, i) => ({
        label: `Part ${i + 1} label`,
        width: 1 + (i % 3),
        depth: 1,
        height: 3,
        category: ['Screws', 'Nuts', 'Washers', 'Tools'][i % 4],
      })),
    });
    expect(encoded(big).length).toBeLessThan(PLAN_LINK_MAX_CHARS);
  });
});
