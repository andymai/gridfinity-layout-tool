import { describe, expect, it } from 'vitest';
import polygonClipping from 'polygon-clipping';
import type { Cutout } from '@/shared/types/bin';
import { MAX_PATH_POINTS } from '@/shared/types/bin';
import type { ToolSetSpec, ToolUnits } from '@/shared/types/toolSet';
import { cutoutOutlineRing, type OutlineRing } from '@/shared/utils/cutoutOutline';
import { sizeEntries, TOOL_FAMILIES, type HexKeySizeEntry } from './catalog';
import { generateToolSet, TOOL_SET_ENTRY_MM, TOOL_SET_WALL_MM } from './generateToolSet';
import { hexKeyStraightFrom } from './hexKeyOutline';
import { closerThan } from './nestLayout';

const family = TOOL_FAMILIES.hexKey;

function specFor(units: ToolUnits, sizes: readonly string[], labelSizeMm = 5): ToolSetSpec {
  return {
    family: 'hexKey',
    units,
    sizes: [...sizes],
    style: 'flat',
    clearanceMm: 0.4,
    labelSizeMm,
    fingerChannel: true,
  };
}

function build(spec: ToolSetSpec) {
  let n = 0;
  const set = generateToolSet(spec, family, {
    setId: 'set',
    idFor: () => `c${n++}`,
    names: { pocket: (s) => s, channel: 'Channel' },
  });
  if (!set) throw new Error('expected a set');
  return set;
}

function ringOf(c: Cutout): OutlineRing {
  const ring = cutoutOutlineRing(c);
  if (ring) return ring;
  return [
    [c.x, c.y],
    [c.x + c.width, c.y],
    [c.x + c.width, c.y + c.depth],
    [c.x, c.y + c.depth],
  ];
}

const presets = (['metric', 'sae'] as const).flatMap((units) =>
  family.presets[units].map((sizes) => ({ units, sizes, n: sizes.length }))
);

describe('hex key tables', () => {
  it.each(['metric', 'sae'] as const)('lists the %s sizes smallest first', (units) => {
    const table = family.table[units];
    for (let i = 1; i < table.length; i++) {
      expect(table[i].acrossFlatsMm).toBeGreaterThan(table[i - 1].acrossFlatsMm);
    }
    for (const entry of table) {
      expect(entry.acrossCornersMm).toBeGreaterThan(entry.acrossFlatsMm);
      expect(entry.longArmMm).toBeGreaterThan(entry.shortArmMm);
    }
  });

  it('holds the ISO 2936 and ASME B18.3 maximums', () => {
    const arms = (units: ToolUnits, key: string) => {
      const [entry] = sizeEntries(family, units, [key]);
      return [entry.longArmMm, entry.shortArmMm];
    };
    expect(arms('metric', '2.5')).toEqual([58.5, 20.5]);
    expect(arms('metric', '5')).toEqual([85, 33]);
    expect(arms('metric', '10')).toEqual([122, 50]);
    // 3.344 x 1.219 in, rounded up to 0.01 mm.
    expect(arms('sae', '1/4')).toEqual([84.94, 30.97]);
  });
});

describe.each(presets)('a $units hex key set of $n', ({ units, sizes }) => {
  const set = build(specFor(units, sizes));
  const pockets = set.cutouts.filter((c) => c.shape === 'path');
  const labels = set.cutouts.filter((c) => c.shape === 'text');
  const channels = set.cutouts.filter((c) => c.shape === 'slot');
  const entries: HexKeySizeEntry[] = sizeEntries(family, units, sizes);

  it('makes one pocket per key, smallest first, each as deep as the key is wide', () => {
    expect(pockets.map((c) => c.name)).toEqual(entries.map((e) => e.key));
    pockets.forEach((pocket, i) => {
      expect(pocket.cutDepth).toBe(entries[i].acrossCornersMm);
      expect(pocket.split).toBeUndefined();
      expect(pocket.path?.length ?? 0).toBeLessThanOrEqual(MAX_PATH_POINTS);
    });
  });

  it('nests each key inside the next larger one, with a wall between', () => {
    for (let i = 1; i < pockets.length; i++) {
      expect(pockets[i].x).toBeLessThan(pockets[i - 1].x);
      expect(pockets[i].y).toBeLessThan(pockets[i - 1].y);
    }
    const flare = 2 * (0.4 + TOOL_SET_ENTRY_MM);
    for (let i = 0; i < pockets.length; i++) {
      for (let j = i + 1; j < pockets.length; j++) {
        expect(closerThan(ringOf(pockets[i]), ringOf(pockets[j]), TOOL_SET_WALL_MM + flare)).toBe(
          false
        );
      }
    }
  });

  it('engraves every size on the top, clear of every pocket', () => {
    expect(labels.map((c) => c.label).sort()).toEqual(entries.map((e) => e.key).sort());
    for (const label of labels) {
      for (const pocket of pockets)
        expect(closerThan(ringOf(pocket), ringOf(label), 1)).toBe(false);
    }
  });

  it('runs one channel across every long arm where it runs straight', () => {
    expect(set.channelDropped).toBe(false);
    expect(channels).toHaveLength(1);
    const channel = ringOf(channels[0]);
    const deepest = Math.max(...entries.map((e) => e.acrossCornersMm));
    expect(channels[0].cutDepth).toBeCloseTo(deepest - 1, 6);
    // Its round ends stay between the outermost and innermost long arms.
    const bottom = pockets[pockets.length - 1].y;
    const top = pockets[0].y + entries[0].acrossCornersMm;
    for (const [, y] of channel) {
      expect(y).toBeGreaterThanOrEqual(bottom - 0.05);
      expect(y).toBeLessThanOrEqual(top + 0.05);
    }
    pockets.forEach((pocket, i) => {
      const meet = polygonClipping.intersection(
        [[...ringOf(pocket), ringOf(pocket)[0]]],
        [[...channel, channel[0]]]
      );
      const points = meet.flat(2);
      expect(points.length).toBeGreaterThan(0);
      // The pocket's outside corner is its lowest left point.
      const straight = pocket.x + hexKeyStraightFrom(entries[i]);
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(straight - 1e-6);
        expect(y).toBeLessThanOrEqual(pocket.y + entries[i].acrossCornersMm + 1e-6);
      }
    });
  });
});

describe('hex key sets at the limits', () => {
  it('stands the channel upright when the tips line up, and tilts it when they drift along', () => {
    const [metric] = family.presets.metric;
    const sae13 = family.presets.sae[1];
    const upright = build(specFor('metric', metric)).cutouts.find((c) => c.shape === 'slot');
    const tilted = build(specFor('sae', sae13)).cutouts.find((c) => c.shape === 'slot');
    expect(upright?.rotation).toBe(0);
    expect(Math.abs(tilted?.rotation ?? 0)).toBeGreaterThan(10);
  });

  it.each(['metric', 'sae'] as const)(
    'engraves every %s size beside its key at the largest engraving',
    (units) => {
      const sizes = family.table[units].map((e) => e.key);
      const set = build(specFor(units, sizes, 12));
      expect(set.cutouts.filter((c) => c.shape === 'text')).toHaveLength(sizes.length);
      expect(set.cutouts.some((c) => c.shape === 'path' && c.engraveLabel === true)).toBe(false);
    }
  );
});
