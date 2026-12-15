import { afterEach, describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { binId, designId } from '@/core/types';
import type { Layout } from '@/core/types';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import type { LinkedSlantFacts } from '@/shared/utils/placedSlant';
import { buildPlanLayout } from './buildPlanLayout';
import { linkPlanDesigns, planDesigns } from './planDesignLinks';
import type { PlanInput } from './planInput';

const FACTS: Readonly<Record<string, LinkedSlantFacts>> = {
  pens: { width: 2, depth: 1, height: 3 },
  // The plan places this one as a quarter turn of the design.
  tape: { width: 1, depth: 2, height: 3 },
  tall: { width: 1, depth: 1, height: 6 },
  rack: { blocked: true },
  // A 2x2 L: its back-right 1x1 unit is empty.
  lshape: {
    width: 2,
    depth: 2,
    height: 3,
    cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
  },
  leaning: {
    width: 2,
    depth: 1,
    height: 3,
    config: { angleDeg: 45, side: 'back', endSupport: true },
  },
};

afterEach(() => registerLinkedSlantResolver(null));

function planned(input: PlanInput): Layout {
  const built = buildPlanLayout(input);
  if (!isOk(built)) throw new Error('the plan did not build');
  return built.value.layout;
}

const linkOf = (layout: Layout, label: string): string | undefined =>
  layout.bins.find((bin) => bin.label === label)?.linkedDesignId;

describe('planDesigns', () => {
  it('names the design of each planned bin, a count giving each copy its own id', () => {
    const designs = planDesigns([
      { label: 'Pens', width: 2, depth: 1, height: 3, count: 2, design: 'pens' },
      { label: 'Plain', width: 1, depth: 1, height: 3 },
      { label: 'Tape', width: 2, depth: 1, height: 3, design: 'tape' },
    ]);
    expect([...designs]).toEqual([
      [binId('plan-bin-1'), designId('pens')],
      [binId('plan-bin-2'), designId('pens')],
      [binId('plan-bin-4'), designId('tape')],
    ]);
  });
});

describe('linkPlanDesigns', () => {
  it('links a bin to a design that this device holds at its size, turned or not', () => {
    registerLinkedSlantResolver((id) => FACTS[id]);
    const input: PlanInput = {
      grid: { width: 6, depth: 4 },
      bins: [
        { label: 'Pens', width: 2, depth: 1, height: 3, design: 'pens' },
        { label: 'Tape', width: 2, depth: 1, height: 3, design: 'tape' },
        { label: 'Plain', width: 1, depth: 1, height: 3 },
      ],
    };
    const { layout, unlinked } = linkPlanDesigns(planned(input), planDesigns(input.bins));
    expect(linkOf(layout, 'Pens')).toBe('pens');
    expect(linkOf(layout, 'Tape')).toBe('tape');
    expect(linkOf(layout, 'Plain')).toBeUndefined();
    expect(unlinked).toBe(0);
  });

  it("gives a linked bin the design's custom shape, and a plain design none", () => {
    registerLinkedSlantResolver((id) => FACTS[id]);
    const { layout } = linkPlanDesigns(
      planned({
        grid: { width: 6, depth: 4 },
        bins: [
          { label: 'L', width: 2, depth: 2, height: 3, design: 'lshape' },
          { label: 'Pens', width: 2, depth: 1, height: 3, design: 'pens' },
        ],
      }),
      planDesigns([
        { label: 'L', width: 2, depth: 2, height: 3, design: 'lshape' },
        { label: 'Pens', width: 2, depth: 1, height: 3, design: 'pens' },
      ])
    );
    const byLabel = (label: string) => layout.bins.find((bin) => bin.label === label);
    expect(byLabel('L')?.cellMask).toEqual(FACTS.lshape.cellMask);
    expect(byLabel('Pens')).not.toHaveProperty('cellMask');
  });

  it('keeps a bin plain when its design is missing, another size or not a bin', () => {
    registerLinkedSlantResolver((id) => FACTS[id]);
    const input: PlanInput = {
      grid: { width: 6, depth: 4 },
      bins: [
        { label: 'Gone', width: 1, depth: 1, height: 3, design: 'deleted' },
        { label: 'Short', width: 1, depth: 1, height: 3, design: 'tall' },
        { label: 'Rack', width: 1, depth: 1, height: 3, design: 'rack' },
      ],
    };
    const plain = planned(input);
    const { layout, unlinked } = linkPlanDesigns(plain, planDesigns(input.bins));
    expect(layout).toBe(plain);
    expect(unlinked).toBe(3);
  });

  it("keeps a bin plain where the layout refuses the design's own slant", () => {
    registerLinkedSlantResolver((id) => FACTS[id]);
    // The drawer ends behind the bin, so the end support of the lean has no room.
    const input: PlanInput = {
      grid: { width: 2, depth: 1 },
      bins: [{ label: 'Leaning', width: 2, depth: 1, height: 3, design: 'leaning' }],
    };
    const { layout, unlinked } = linkPlanDesigns(planned(input), planDesigns(input.bins));
    expect(linkOf(layout, 'Leaning')).toBeUndefined();
    expect(unlinked).toBe(1);
  });

  it('links a bin in the stash on its size alone', () => {
    registerLinkedSlantResolver((id) => FACTS[id]);
    const input: PlanInput = {
      grid: { width: 1, depth: 1 },
      bins: [
        { label: 'First', width: 1, depth: 1, height: 3 },
        { label: 'Pens', width: 2, depth: 1, height: 3, design: 'pens' },
      ],
    };
    const { layout, unlinked } = linkPlanDesigns(planned(input), planDesigns(input.bins));
    const pens = layout.bins.find((bin) => bin.label === 'Pens');
    expect(pens?.layerId).toBe(STAGING_ID);
    expect(pens?.linkedDesignId).toBe('pens');
    expect(unlinked).toBe(0);
  });
});
