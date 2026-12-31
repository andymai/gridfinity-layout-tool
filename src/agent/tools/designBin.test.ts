import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { designBinData, designBinInput } from '@/agent/contract';
import type { DesignBinInput } from '@/agent/contract';
import { PARTS_BIN_TEXT } from '@/agent/contract/partsBinText';
import { LOW_FRONT_LABEL_MIN_HEIGHT_MM } from '@/shared/types/bin';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { designForFiles, readDesignFile } from '@/features/bin-designer/domain';
import {
  DESIGN_HASH_PREFIX,
  DESIGN_LINK_MAX_CHARS,
  decodeDesignLink,
  designLinkUrl,
} from '@/shared/plan/designLink';
import type { DesignExportFormat } from '@/shared/plan/designLink';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { toolSetStep } from '@/features/bin-designer/utils/toolSetStep';
import { expectOk } from '@/test/testUtils';
import { runDesignBin } from './designBin';

const context = { origin: 'https://example.test' };
const tray = {
  name: 'Screw tray',
  set: [
    { path: 'width', value: 3 },
    { path: 'depth', value: 2 },
    { path: 'height', value: 4 },
    { path: 'compartments.cols', value: 3 },
  ],
};

async function designIn(link: string): Promise<{ name: string; params: Record<string, unknown> }> {
  const value = link.slice(link.indexOf(DESIGN_HASH_PREFIX) + DESIGN_HASH_PREFIX.length);
  const design = readDesignFile(expectOk(await decodeDesignLink(value)));
  if (design === null) throw new Error('The link holds no design that the designer opens.');
  return design;
}

describe('runDesignBin', () => {
  it('prints a label plate in a front that is asked for too low, as the tool text says', async () => {
    const lowFront = { side: 'front', heightMm: 8, angleDeg: 45, label: { plates: 'wide' } };
    const output = await runDesignBin(
      {
        name: 'Screws',
        set: [
          { path: 'height', value: 6 },
          { path: 'lowFront', value: lowFront },
        ],
      },
      context
    );
    const { link, findings } = designBinData.strict().parse(output.data);
    expect(findings).toEqual([]);
    const params = migrateParams((await designIn(link)).params);
    expect(resolveLowFront(params)?.heightMm).toBe(LOW_FRONT_LABEL_MIN_HEIGHT_MM);
    expect(planLowFrontLabel(params).plates).toHaveLength(1);
  });

  it('makes a parts bin in one call from the examples of the tool text', async () => {
    const examples = [...PARTS_BIN_TEXT.matchAll(/\{[^{}]*\}/g)].map(
      ([json]) => JSON.parse(json) as Record<string, unknown>
    );
    const [wide, cells, band] = examples;
    expect(examples).toHaveLength(3);
    for (const label of [wide, cells]) {
      const lowFront = { side: 'front', heightMm: 14, angleDeg: 45, label };
      const output = await runDesignBin(
        {
          name: 'Screws',
          set: [
            { path: 'depth', value: 4 },
            { path: 'height', value: 6 },
            { path: 'lowFront', value: lowFront },
            { path: 'floorTexture', value: { pattern: 'diamond', scale: 1, straightEdges: true } },
            { path: 'wallTexture', value: { pattern: 'ribs' } },
            { path: 'featureColors.bottomAccent', value: band },
          ],
        },
        context
      );
      expect(output.content).toContain('found no problem');
      const { settings, findings } = designBinData.strict().parse(output.data);
      expect(settings).toMatchObject({ lowFront, wallThickness: 2 });
      expect(findings).toEqual([]);
    }
  });

  it('designs a bin from the defaults and gives a link that holds it', async () => {
    const output = await runDesignBin(tray, context);
    expect(output.isError).toBe(false);
    const data = designBinData.strict().parse(output.data);
    expect(data.size).toEqual({
      width: 3,
      depth: 2,
      height: 4,
      widthMm: 126,
      depthMm: 84,
      heightMm: 32.4,
    });
    expect(data.changes.map((change) => change.path)).toEqual(
      expect.arrayContaining(['width', 'height', 'compartments.cols'])
    );
    expect(data.link).toMatch(/^https:\/\/example\.test\/designer#design=v1\./);
    const design = await designIn(data.link);
    expect(design.name).toBe('Screw tray');
    const { cutouts, ...listed } = design.params;
    expect(cutouts).toEqual([]);
    expect(listed).toEqual(data.settings);
    expect(output.content).toContain('3 x 2 units, 4u tall (126 x 84 x 32.4 mm');
    expect(output.content).toContain(data.link);
  });

  it('leans a wall at a draft angle, and keeps the angle when the height changes', async () => {
    const lean = (taper: Record<string, unknown> | undefined): number => {
      const right = taper?.right;
      return typeof right === 'number' ? right : NaN;
    };
    const first = await runDesignBin(
      {
        name: 'Case bin',
        set: [
          { path: 'height', value: 4 },
          {
            path: 'overhang',
            value: {
              enabled: true,
              left: 0,
              right: 0,
              front: 0,
              back: 0,
              taper: {
                enabled: true,
                profile: 'draft',
                bandHeight: 0,
                left: 0,
                right: 0,
                front: 0,
                back: 0,
                angleDeg: { left: 0, right: 2, front: 0, back: 0 },
              },
            },
          },
        ],
      },
      context
    );
    expect(first.isError).toBe(false);
    const overhang = first.data?.settings.overhang as Record<string, unknown> | undefined;
    const taper = overhang?.taper as Record<string, unknown> | undefined;
    expect(lean(taper)).toBe(0.81);
    expect(overhang?.right).toBe(0.81);

    const taller = await runDesignBin(
      { name: 'Case bin', set: [{ path: 'height', value: 8 }], base: first.data?.link },
      context
    );
    const tallTaper = (taller.data?.settings.overhang as Record<string, unknown> | undefined)
      ?.taper as Record<string, unknown> | undefined;
    expect(lean(tallTaper)).toBe(1.79);
    expect(tallTaper?.angleDeg).toEqual({ left: 0, right: 2, front: 0, back: 0 });
  });

  it('refuses a draft lean past 45 degrees', async () => {
    const first = await runDesignBin(
      {
        name: 'Case bin',
        set: [
          {
            path: 'overhang',
            value: {
              enabled: true,
              left: 0,
              right: 0,
              front: 0,
              back: 0,
              taper: {
                enabled: true,
                profile: 'draft',
                bandHeight: 0,
                left: 0,
                right: 0,
                front: 0,
                back: 0,
                angleDeg: { left: 0, right: 50, front: 0, back: 0 },
              },
            },
          },
        ],
      },
      context
    );
    expect(first.isError).toBe(true);
    expect(first.content).toContain('overhang');
    expect(first.content).toContain('out of range');
  });

  it('changes an earlier design through its link, and keeps what the call does not name', async () => {
    const first = await runDesignBin(tray, context);
    const second = await runDesignBin(
      { name: 'Screw tray, tall', set: [{ path: 'height', value: 6 }], base: first.data?.link },
      context
    );
    expect(second.isError).toBe(false);
    expect(second.data?.size).toMatchObject({ width: 3, depth: 2, height: 6 });
    expect(second.data?.changes.map((change) => change.path)).toContain('height');
    expect((second.data?.settings.compartments as { cols: number }).cols).toBe(3);
    expect((await designIn(second.data?.link ?? '')).name).toBe('Screw tray, tall');
  });

  it('gives a drawing with the outer size of the bin', async () => {
    const run = await runDesignBin(designBinInput.parse(tray), context);
    expect(run.drawing?.svg).toContain('>125.5 x 83.5 mm<');
    expect(run.drawing?.width).toBeCloseTo(2 * 125.5 + 7.5 * (125.5 / 14), 1);
  });

  it('counts raised walls and the stacking lip in the standing height', async () => {
    const heightOf = async (set: DesignBinInput['set']): Promise<number> =>
      (await runDesignBin({ name: 'Bin', set }, context)).data?.size.heightMm ?? Number.NaN;
    const bare = await heightOf([{ path: 'base.stackingLip', value: false }]);
    const lipped = await heightOf([{ path: 'height', value: 3 }]);
    const raised = await heightOf([{ path: 'extraWallHeightMm', value: 10 }]);
    expect(bare).toBe(21);
    expect(lipped).toBeGreaterThan(bare);
    expect(raised).toBeCloseTo(lipped + 10, 5);
  });

  it('says not set for a setting that had no value', async () => {
    const output = await runDesignBin(
      { name: 'Tiled', set: [{ path: 'base.tile', value: true }] },
      context
    );
    expect(output.data?.changes).toEqual([{ path: 'base.tile', from: null, to: true }]);
    expect(output.content).toContain('base.tile from not set to true');
  });

  it('keeps a tool set of the base design as its recipe in the new link', async () => {
    const spec: ToolSetSpec = {
      family: 'combinationWrench',
      units: 'metric',
      sizes: ['8', '10', '13', '17', '19'],
      style: 'flat',
      clearanceMm: 0.4,
      labelSizeMm: 5,
      fingerChannel: true,
    };
    let part = 0;
    const step = toolSetStep(
      {
        ...DEFAULT_BIN_PARAMS,
        width: 8,
        depth: 5,
        height: 6,
        style: 'solid',
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      },
      spec,
      {
        setId: 'S',
        partId: () => `S-${(part += 1)}`,
        names: { pocket: (size) => `${size} mm wrench`, channel: 'Finger channel' },
        printBedSize: 256,
        printBedDepth: undefined,
        halfGridMode: false,
      }
    );
    if (step.kind !== 'placed') throw new Error(`expected a placed step, got ${step.kind}`);
    const whole = expectOk(
      designLinkUrl(context.origin, { name: 'Wrenches', params: step.params })
    );

    const output = await runDesignBin(
      { name: 'Wrenches, no lip', set: [{ path: 'base.stackingLip', value: false }], base: whole },
      context
    );

    expect(output.isError).toBe(false);
    const link = output.data?.link ?? '';
    expect(whole).toMatch(/#design=v1\./);
    expect(link).toMatch(/#design=v2\./);
    expect(link.length * 3).toBeLessThan(whole.length);
    expect((await designIn(link)).params.cutouts).toEqual((await designIn(whole)).params.cutouts);
  });

  describe('with a tool set', () => {
    const wrenches = {
      name: 'Wrench tray',
      set: [],
      toolSet: {
        family: 'combinationWrench' as const,
        units: 'metric' as const,
        sizes: ['8', '10', '12', '13', '14', '17', '19'],
      },
    };
    const partsIn = (params: Record<string, unknown>, role: string): string[] =>
      (params.cutouts as { id: string; toolSetPart?: string }[])
        .filter((cutout) => cutout.toolSetPart?.startsWith(`${role}:`) === true)
        .map((cutout) => cutout.id);

    it('makes the bin solid, grows it and cuts a pocket for each size', async () => {
      const output = await runDesignBin(wrenches, context);
      expect(output.isError).toBe(false);
      const data = designBinData.strict().parse(output.data);
      expect(data.toolSet).toEqual({ id: 'toolset-1', pockets: 7, fingerChannel: true });
      expect(data.changes).toEqual(
        expect.arrayContaining([
          { path: 'style', from: 'standard', to: 'solid' },
          { path: 'width', from: 2, to: data.size.width },
        ])
      );
      expect(data.size.width).toBeGreaterThan(2);
      expect(data.settings).not.toHaveProperty('cutouts');
      expect(data.settings.cutoutToolSets).toMatchObject({
        'toolset-1': { sizes: wrenches.toolSet.sizes },
      });
      const design = await designIn(data.link);
      expect(partsIn(design.params, 'pocket')).toHaveLength(7);
      expect(partsIn(design.params, 'label')).toHaveLength(7);
      expect(output.content).toContain(
        'Tool set toolset-1: 7 pockets for metric combination wrenches'
      );
    });

    it('gives a link that holds the set as its recipe, far under the link limit', async () => {
      const output = await runDesignBin(wrenches, context);
      expect(output.data?.link).toMatch(/#design=v2\./);
      expect(output.data?.link.length).toBeLessThan(DESIGN_LINK_MAX_CHARS / 2);
      expect(output.content.length).toBeLessThan(12_000);
    });

    it('adds a second set through the link and keeps the first', async () => {
      const first = await runDesignBin(wrenches, context);
      const second = await runDesignBin(
        {
          name: 'Wrench and hex tray',
          set: [],
          base: first.data?.link,
          toolSet: { family: 'hexKey', units: 'metric', sizes: ['2', '3', '4'] },
        },
        context
      );
      expect(second.data?.toolSet).toEqual({ id: 'toolset-2', pockets: 3, fingerChannel: true });
      expect(second.data?.changes.map((change) => change.path)).not.toContain('style');
      const before = await designIn(first.data?.link ?? '');
      const after = await designIn(second.data?.link ?? '');
      expect(partsIn(after.params, 'pocket')).toEqual([
        ...partsIn(before.params, 'pocket'),
        'toolset-2-1',
        'toolset-2-2',
        'toolset-2-3',
      ]);
      expect(second.data?.link).toMatch(/#design=v2\./);
    });

    it('keeps the set through a later change of a setting', async () => {
      const first = await runDesignBin(wrenches, context);
      const taller = await runDesignBin(
        { name: 'Tall', set: [{ path: 'height', value: 8 }], base: first.data?.link },
        context
      );
      expect(taller.data?.toolSet).toBeUndefined();
      expect(partsIn((await designIn(taller.data?.link ?? '')).params, 'pocket')).toHaveLength(7);
    });

    it('gives the same bytes on a second run', async () => {
      expect(JSON.stringify(await runDesignBin(wrenches, context))).toBe(
        JSON.stringify(await runDesignBin(wrenches, context))
      );
    });

    it('makes a spacer bin solid in the run that clears the spacer', async () => {
      const spacer = await runDesignBin(
        { name: 'Spacer', set: [{ path: 'base.spacer', value: true }] },
        context
      );
      const blocked = await runDesignBin({ ...wrenches, base: spacer.data?.link }, context);
      expect(blocked.isError).toBe(true);
      expect(blocked.content).toContain('style: ');

      const cleared = await runDesignBin(
        { ...wrenches, base: spacer.data?.link, set: [{ path: 'base.spacer', value: false }] },
        context
      );
      expect(cleared.isError).toBe(false);
      expect(cleared.data?.toolSet?.pockets).toBe(7);

      const full = [
        { path: 'base.spacer', value: false },
        ...Array.from({ length: 39 }, () => ({ path: 'height', value: 4 })),
      ];
      const most = await runDesignBin({ ...wrenches, base: spacer.data?.link, set: full }, context);
      expect(most.isError).toBe(false);
      expect(most.data?.toolSet?.pockets).toBe(7);
    });

    it('takes the most settings that a call holds beside a set', async () => {
      const set = Array.from({ length: 40 }, () => ({ path: 'height', value: 4 }));
      expect(designBinInput.safeParse({ ...wrenches, set }).success).toBe(true);
      const output = await runDesignBin({ ...wrenches, set }, context);
      expect(output.isError).toBe(false);
      expect(output.data?.settings.style).toBe('solid');
    });

    it('lists no lid cutouts in the settings', async () => {
      const first = await runDesignBin(tray, context);
      const base = await designIn(first.data?.link ?? '');
      const lid = base.params.lid as Record<string, unknown>;
      const hole = { id: 'hole', shape: 'rectangle', x: 5, y: 5, width: 8, height: 8, depth: 2 };
      const withLid = expectOk(
        designLinkUrl(context.origin, {
          name: 'Lid',
          params: { ...base.params, lid: { ...lid, cutouts: [hole] } },
        })
      );
      const output = await runDesignBin(
        { name: 'Lid', set: [{ path: 'height', value: 7 }], base: withLid },
        context
      );
      expect(output.isError).toBe(false);
      expect(output.data?.settings.lid).not.toHaveProperty('cutouts');
      const kept = (await designIn(output.data?.link ?? '')).params.lid as { cutouts: unknown[] };
      expect(kept.cutouts).toHaveLength(1);
    });

    it('takes settings and a set in one call', async () => {
      const output = await runDesignBin(
        { ...wrenches, set: [{ path: 'base.stackingLip', value: false }] },
        context
      );
      expect(output.data?.toolSet?.pockets).toBe(7);
      expect((output.data?.settings.base as { stackingLip: boolean }).stackingLip).toBe(false);
    });

    it.each([
      [
        'a size that the catalog does not hold',
        { ...wrenches, toolSet: { ...wrenches.toolSet, sizes: ['8', '99'] } },
        'toolSet: The metric catalog has no size "99". Its sizes are 6, 7, 8, ',
      ],
      [
        'a size that is there twice',
        { ...wrenches, toolSet: { ...wrenches.toolSet, sizes: ['8', '8'] } },
        'toolSet: sizes names "8" twice.',
      ],
      [
        'a style that cuts no pockets',
        { ...wrenches, set: [{ path: 'style', value: 'standard' }] },
        'toolSet: The design is not a solid bin',
      ],
    ])('refuses %s', async (_name, input, reason) => {
      const output = await runDesignBin(input, context);
      expect(output.isError).toBe(true);
      expect(output.data).toBeUndefined();
      expect(output.content).toContain(reason);
    });
  });

  describe('checks', () => {
    const run = (input: unknown) => runDesignBin(designBinInput.parse(input), context);
    const wide = [
      { path: 'width', value: 7 },
      { path: 'depth', value: 2 },
    ];

    it('finds no problem in a small bin on the default bed', async () => {
      const output = await run({ name: 'Small', set: [{ path: 'width', value: 3 }] });
      expect(output.data?.bedMm).toEqual({ width: 256, depth: 256 });
      expect(output.data?.findings).toEqual([]);
      expect(output.content).toContain(
        'The checks of the bin designer on a 256 x 256 mm print bed found no problem.'
      );
      expect(output.content).not.toContain('pockets on the floor');
    });

    it('warns that a bin wider than the bed prints in pieces', async () => {
      const output = await run({ name: 'Wide', set: wide });
      expect(output.data?.findings).toEqual([
        {
          code: 'needsSplit',
          severity: 'warning',
          mm: 256,
          text: 'Warning: The bin is larger than the 256 mm print bed, so it prints in pieces.',
        },
      ]);
      expect(output.content).toContain(
        'The checks of the bin designer on a 256 x 256 mm print bed found:\n- Warning: The bin is larger than the 256 mm print bed, so it prints in pieces.'
      );
    });

    it('checks on the bed of the call, which can have two sides', async () => {
      const fits = await run({
        name: 'Wide',
        set: wide,
        bed: { width: 30, depth: 20, unit: 'cm' },
      });
      expect(fits.data?.bedMm).toEqual({ width: 300, depth: 200 });
      expect(fits.data?.findings).toEqual([]);
      const small = await run({
        name: 'Small',
        set: [{ path: 'width', value: 5 }],
        bed: { width: 7, unit: 'in' },
      });
      expect(small.data?.bedMm).toEqual({ width: 177.8, depth: 177.8 });
      expect(small.data?.findings.map((finding) => finding.code)).toEqual(['needsSplit']);
    });

    it('reports a problem for a bin that stays whole and is larger than the bed', async () => {
      const output = await run({
        name: 'Whole',
        set: [...wide, { path: 'splitToFitBed', value: false }],
      });
      expect(output.isError).toBe(false);
      expect(output.data?.findings).toEqual([
        expect.objectContaining({ code: 'partOverBed', severity: 'problem' }),
      ]);
      expect(output.content).toContain('- Problem: The bin is larger than the 256 mm print bed');
    });

    it('checks the design of a base link with no change, and gives the same link', async () => {
      const first = await run({ name: 'Wide', set: wide });
      const checked = await run({
        name: 'Wide',
        base: first.data?.link,
        bed: { width: 300, unit: 'mm' },
      });
      expect(checked.isError).toBe(false);
      expect(checked.content).toContain(
        'The call changed nothing: it checked the design of the base link.'
      );
      expect(checked.data?.changes).toEqual([]);
      expect(checked.data?.findings).toEqual([]);
      expect(checked.data?.link).toBe(first.data?.link);
    });

    it('keeps the name of the base design in a check', async () => {
      const first = await run({ name: 'Screw tray', set: wide });
      const checked = await run({ name: 'Check tray', base: first.data?.link });
      expect(checked.data?.name).toBe('Screw tray');
      expect(checked.data?.link).toBe(first.data?.link);
      expect(checked.content).toContain('Bin design "Screw tray"');
      expect((await designIn(checked.data?.link ?? '')).name).toBe('Screw tray');
      const renamed = await run({ name: 'Wide tray', base: first.data?.link, set: wide });
      expect(renamed.data?.name).toBe('Wide tray');
    });

    it('names no bed length in a finding for a bed with two sides', async () => {
      const output = await run({
        name: 'Deep',
        set: [
          { path: 'width', value: 3 },
          { path: 'depth', value: 4 },
        ],
        bed: { width: 300, depth: 100, unit: 'mm' },
      });
      expect(output.data?.findings).toEqual([
        {
          code: 'needsSplit',
          severity: 'warning',
          text: 'Warning: The bin is larger than the print bed, so it prints in pieces.',
        },
      ]);
      expect(output.content).toContain('on a 300 x 100 mm print bed found:');
    });

    it('finds no pocket problem in a tool set that the editor placed', async () => {
      const output = await run({
        name: 'Keys',
        toolSet: { family: 'hexKey', units: 'metric', sizes: ['2', '3', '4'] },
      });
      expect(output.data?.findings.filter((f) => f.code.startsWith('pocket'))).toEqual([]);
    });

    it('names a thin wall between two pockets in the design of a base link', async () => {
      const solid = await run({ name: 'Tray', set: [{ path: 'style', value: 'solid' }, ...wide] });
      const base = await designIn(solid.data?.link ?? '');
      const cutouts = [
        createDefaultCutout('a', 'rectangle', 10, 10, 30, 20),
        createDefaultCutout('b', 'rectangle', 40.8, 10, 30, 20),
      ];
      const link = expectOk(
        designLinkUrl(context.origin, { name: 'Tray', params: { ...base.params, cutouts } })
      );
      const output = await run({ name: 'Tray', base: link });
      expect(output.data?.findings).toContainEqual(
        expect.objectContaining({ code: 'pocketThinWall', severity: 'warning', count: 2 })
      );
      expect(output.content).toContain('found:');

      const oblong = await run({
        name: 'Tray',
        base: link,
        bed: { width: 250, depth: 200, unit: 'mm' },
      });
      const thin = oblong.data?.findings.find((f) => f.code === 'pocketThinWall');
      expect(thin?.mm).toBeGreaterThan(0);
      expect(oblong.data?.findings.find((f) => f.code === 'needsSplit')).not.toHaveProperty('mm');
    });

    it('runs no pocket check on more copies than the limit', async () => {
      const solid = await run({ name: 'Tray', set: [{ path: 'style', value: 'solid' }, ...wide] });
      const base = await designIn(solid.data?.link ?? '');
      const repeat = { mode: 'grid', cols: 21, rows: 20, pitchX: 3, pitchY: 3 };
      const cutouts = [
        { ...createDefaultCutout('a', 'rectangle', 5, 5, 2, 2), array: repeat },
        createDefaultCutout('b', 'rectangle', 6.5, 5, 2, 2),
      ];
      const link = expectOk(
        designLinkUrl(context.origin, { name: 'Tray', params: { ...base.params, cutouts } })
      );
      const output = await run({ name: 'Tray', base: link });
      const pocket = output.data?.findings.filter((f) => f.code.startsWith('pocket'));
      expect(pocket).toEqual([
        {
          code: 'pocketsTooMany',
          severity: 'warning',
          text: 'Warning: The design has more than 400 pocket copies, the most that the pocket checks run on, so no pocket is checked.',
        },
      ]);
      expect(designBinData.strict().safeParse(output.data).success).toBe(true);
    });

    it.each([
      { width: 41, unit: 'mm' },
      { width: 220, depth: 3001, unit: 'mm' },
    ])('refuses a print bed outside what the app stores: %o', async (bed) => {
      const output = await run({ name: 'Wide', set: wide, bed });
      expect(output.isError).toBe(true);
      expect(output.content).toBe('A print bed side must be from 42 to 3000 mm.');
    });
  });

  it('refuses a call with no setting and no tool set', async () => {
    const output = await runDesignBin({ name: 'Empty', set: [] }, context);
    expect(output.isError).toBe(true);
    expect(output.content).toBe(
      'Give one setting or more in set, a toolSet, pockets, or a base link to check.'
    );
  });

  it('gives the same bytes on a second run', async () => {
    expect(JSON.stringify(await runDesignBin(tray, context))).toBe(
      JSON.stringify(await runDesignBin(tray, context))
    );
  });

  it.each([
    ['a size past what the designer makes', { path: 'width', value: 400 }, 'width'],
    ['a setting that does not exist', { path: 'turboMode', value: true }, 'turboMode'],
    ['a setting that follows the layout', { path: 'gridUnitMm', value: 50 }, 'gridUnitMm'],
    [
      'a value of the wrong kind',
      { path: 'compartments.cols', value: 'three' },
      'compartments.cols',
    ],
  ])('refuses %s and names the setting', async (_name, change, named) => {
    const output = await runDesignBin({ name: 'Bad', set: [change] }, context);
    expect(output.isError).toBe(true);
    expect(output.data).toBeUndefined();
    expect(output.content).toContain(named);
  });

  it.each([
    ['a value over its limit', { path: 'slide.clearanceMm', value: 2.5 }, 'slide'],
    [
      'an incomplete taper with a side over its limit',
      { path: 'overhang.taper', value: { profile: 'chamfer', bandHeight: 10, left: 43 } },
      'overhang',
    ],
  ])('refuses %s, which the designer does not take', async (_name, change, named) => {
    const width = { path: 'width', value: 3 };
    const output = await runDesignBin({ name: 'Bad', set: [width, change] }, context);
    expect(output.isError).toBe(true);
    expect(output.content).toContain(`${named}: The designer does not take this value.`);
  });

  it.each([
    ['label.edges', 'left', 'one of back, front, both'],
    ['handles.right.cornerRadius', 'x', 'a number'],
  ])('refuses %s as %j, and names what it takes', async (path, value, takes) => {
    const output = await runDesignBin({ name: 'Bad', set: [{ path, value }] }, context);
    expect(output.isError).toBe(true);
    expect(output.content).toContain(`${path} takes ${takes}.`);
  });

  it.each([
    ['overhang.taper', { profile: 'chamfer', bandHeight: 10, left: 6 }],
    ['slotConfig.customGrid', null],
  ])('takes an incomplete %s, and gives a link that the designer opens', async (path, value) => {
    const output = await runDesignBin({ name: 'Part', set: [{ path, value }] }, context);
    expect(output.isError, output.content).toBe(false);
    expect((await designIn(output.data?.link ?? '')).name).toBe('Part');
  });

  it.each([
    ['overhang.taper.bandHeight', 10, 'overhang.taper.left, right, front or back'],
    ['overhang.taper.angleDeg.left', 3, 'overhang.taper.profile = "draft"'],
  ])('refuses %s alone, and names the missing taper settings', async (path, value, missing) => {
    const output = await runDesignBin({ name: 'Part', set: [{ path, value }] }, context);
    expect(output.isError).toBe(true);
    expect(output.content).toContain(missing);
  });

  it('refuses the low-profile base with no tool that this door lacks', async () => {
    const output = await runDesignBin(
      { name: 'Bad', set: [{ path: 'base.lowProfile', value: true }] },
      context
    );
    expect(output.isError).toBe(true);
    expect(output.content).toContain('base.lowProfile');
    expect(output.content).toContain("the layout's settings");
    expect(output.content).not.toMatch(/propose_|setLowProfileBase/);
  });

  it('names the settings beside a refused one, so the next call can pick a real one', async () => {
    const top = await runDesignBin(
      { name: 'Bad', set: [{ path: 'turboMode', value: 1 }] },
      context
    );
    expect(top.content).toMatch(/The top-level settings are: width, depth, height, /);
    const nested = await runDesignBin(
      { name: 'Bad', set: [{ path: 'base.magnets', value: true }] },
      context
    );
    expect(nested.content).toMatch(/The settings of base are: style, /);
  });

  it.each([
    ['a link with no design', 'https://example.test/designer#design=v1.AAAA'],
    ['a link from a newer version', 'https://example.test/designer#design=v2.AAAA'],
  ])('refuses %s as the base', async (_name, base) => {
    const output = await runDesignBin({ ...tray, base }, context);
    expect(output.isError).toBe(true);
    expect(output.content).toContain('base link');
  });
});

describe('designBinInput', () => {
  it('names no tool of the app panel, and keeps each change strict', () => {
    expect(JSON.stringify(z.toJSONSchema(designBinInput))).not.toContain('read_my');
    const extra = { name: 'A', set: [{ path: 'width', value: 2, note: 'x' }] };
    expect(designBinInput.safeParse(extra).success).toBe(false);
    expect(designBinInput.safeParse({ name: 'A', set: [{ path: 'width' }] }).success).toBe(false);
  });

  it('tells the model in pockets how to add a knife slot', () => {
    const pockets = JSON.stringify(z.toJSONSchema(designBinInput.shape.pockets));
    expect(pockets).toContain('shape knifeSlot');
    expect(pockets).toContain('The preset sets its size and its depth');
    expect(pockets).toContain(
      'start exits through the left wall at rotation 0, the back at 90, the right at 180 and the front at 270'
    );
    expect(pockets).toContain('Place the open end at its exit wall');
    expect(pockets).toContain('A knife slot needs a solid bin');
  });
});

describe('readDesignFile', () => {
  const file = (params: unknown, type = 'gridfinity-bin-design'): string =>
    JSON.stringify({ type, version: '1.0', name: 'A bin', params });

  it('reads a design file as the designer loads it', () => {
    expect(readDesignFile(file(DEFAULT_BIN_PARAMS))?.params.width).toBe(DEFAULT_BIN_PARAMS.width);
  });

  it('gives a low-profile design standard feet, as the link opener does', () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, lowProfile: true };
    const design = readDesignFile(file({ ...DEFAULT_BIN_PARAMS, base }));
    expect(design?.params.base).not.toHaveProperty('lowProfile');
  });

  it('refuses a design file with no version', () => {
    const json = JSON.stringify({
      type: 'gridfinity-bin-design',
      name: 'A',
      params: DEFAULT_BIN_PARAMS,
    });
    expect(readDesignFile(json)).toBeNull();
  });

  it('takes the unit sizes that the designer controls can set', () => {
    const wide = { ...DEFAULT_BIN_PARAMS, gridUnitMm: 100, heightUnitMm: 25 };
    expect(readDesignFile(file(wide))).not.toBeNull();
  });

  it.each([
    ['text that is not JSON', 'nope'],
    ['another type of file', file(DEFAULT_BIN_PARAMS, 'layout')],
    ['a size past what the designer makes', file({ ...DEFAULT_BIN_PARAMS, width: 400 })],
    ['settings with no structure', file({ width: 1 })],
  ])('refuses %s', (_name, json) => {
    expect(readDesignFile(json)).toBeNull();
  });
});

describe('runDesignBin with pockets', () => {
  const room = [
    { path: 'width', value: 3 },
    { path: 'depth', value: 2 },
    { path: 'height', value: 6 },
  ];
  const two = [
    { path: 'new.1', value: { shape: 'rectangle', x: 10, y: 10, width: 30, depth: 20 } },
    { path: 'new.2', value: { shape: 'circle', x: 60, y: 12, width: 16, depth: 16, cutDepth: 8 } },
  ];
  const tray = { name: 'Insert', set: room, pockets: two };
  const idsIn = async (link: string | undefined): Promise<string[]> =>
    ((await designIn(link ?? '')).params.cutouts as { id: string }[]).map((cutout) => cutout.id);

  it('makes the bin solid and adds each pocket with an id that the result lists', async () => {
    const output = await runDesignBin(designBinInput.parse(tray), context);
    expect(output.isError).toBe(false);
    const data = designBinData.strict().parse(output.data);
    expect(data.settings.style).toBe('solid');
    expect(data.floor).toMatchObject({ added: 2, changed: 0, removed: 0, total: 2 });
    expect(data.floor?.pockets.map(({ id, shape, x, width }) => ({ id, shape, x, width }))).toEqual(
      [
        { id: 'pocket-1', shape: 'rectangle', x: 10, width: 30 },
        { id: 'pocket-2', shape: 'circle', x: 60, width: 16 },
      ]
    );
    expect(await idsIn(data.link)).toEqual(['pocket-1', 'pocket-2']);
    expect(output.content).toContain('Pockets: 2 added, 0 changed and 0 removed.');
    expect(output.content).toContain('- id "pocket-2": circle, 16 mm across at x 60, y 12');
    expect((await runDesignBin(designBinInput.parse(tray), context)).data?.link).toBe(data.link);
  });

  it('changes and removes a pocket of a base link by its id, and gives a new one a free id', async () => {
    const first = await runDesignBin(tray, context);
    const second = await runDesignBin(
      {
        name: 'Insert',
        set: [],
        base: first.data?.link,
        pockets: [
          { path: 'pocket-1.width', value: 40 },
          { path: 'pocket-2', value: null },
          { path: 'new.1', value: { shape: 'slot', x: 60, y: 40, width: 40, depth: 10 } },
        ],
      },
      context
    );
    expect(second.isError).toBe(false);
    expect(second.data?.floor).toMatchObject({ added: 1, changed: 1, removed: 1, total: 2 });
    expect(second.data?.floor?.pockets.map(({ id, width }) => ({ id, width }))).toEqual([
      { id: 'pocket-1', width: 40 },
      { id: 'pocket-3', width: 40 },
    ]);
    expect(second.data?.changes).toEqual([]);
  });

  it('hides a pocket of a base link, which stays in the design and cuts nothing', async () => {
    const first = await runDesignBin(tray, context);
    const second = await runDesignBin(
      {
        name: 'Insert',
        set: [],
        base: first.data?.link,
        pockets: [{ path: 'pocket-2.hidden', value: true }],
      },
      context
    );
    expect(second.isError).toBe(false);
    expect(second.data?.floor).toMatchObject({ added: 0, changed: 1, removed: 0 });
    const cutouts = (await designIn(second.data?.link ?? '')).params.cutouts as {
      id: string;
      hidden?: boolean;
    }[];
    expect(cutouts.map(({ id, hidden }) => [id, hidden === true])).toEqual([
      ['pocket-1', false],
      ['pocket-2', true],
    ]);
  });

  it('runs an arrange tool on the pockets, and names the smaller bin after a fit', async () => {
    const packed = await runDesignBin(
      { ...tray, pockets: [...two, { path: 'arrange.1', value: { gap: 4 } }] },
      context
    );
    expect(packed.isError).toBe(false);
    expect(packed.data?.floor?.pockets.map(({ x, y }) => ({ x, y }))).not.toEqual([
      { x: 10, y: 10 },
      { x: 60, y: 12 },
    ]);
    expect(packed.data?.floor?.room).toBeUndefined();
    // No card shows thin plastic to the reader here, so a gap keeps the plastic that prints well.
    const square = { shape: 'rectangle', x: 60, y: 12, width: 16, depth: 16 };
    const narrow = await runDesignBin(
      {
        ...tray,
        pockets: [
          two[0],
          { path: 'new.2', value: square },
          { path: 'arrange.1', value: { gap: 1 } },
        ],
      },
      context
    );
    expect(narrow.isError).toBe(true);
    expect(narrow.content).toContain('leaves 1 mm of plastic');
    expect(narrow.content).toContain('under the 1.2 mm that prints well. Give a larger gap');

    const tight = await runDesignBin(
      { ...tray, pockets: [two[0], { path: 'fit.1', value: {} }] },
      context
    );
    expect(tight.data?.floor?.room).toEqual([
      { path: 'width', value: 1 },
      { path: 'depth', value: 1 },
    ]);
    expect(tight.content).toContain(
      'call design_bin with this link as base and set [{"path":"width","value":1},{"path":"depth","value":1}]'
    );
    const shrunk = await runDesignBin(
      { name: 'Insert', set: tight.data?.floor?.room ?? [], base: tight.data?.link },
      context
    );
    expect(shrunk.data?.size).toMatchObject({ width: 1, depth: 1 });
    expect(shrunk.data?.findings.filter((f) => f.code.startsWith('pocket'))).toEqual([]);
  });

  it('lists the pockets of a design for a call that changes none', async () => {
    const first = await runDesignBin(tray, context);
    const read = await runDesignBin(
      { name: 'x', set: [], base: first.data?.link, listPockets: true },
      context
    );
    expect(read.data?.name).toBe('Insert');
    expect(read.data?.floor).toMatchObject({ added: 0, changed: 0, removed: 0, total: 2 });
    expect(read.content).toContain('The call changed nothing');

    const open = await runDesignBin({ name: 'Open', set: room, listPockets: true }, context);
    expect(open.data?.floor).toBeUndefined();
    expect(open.content).toContain('The design is not a solid bin, so its floor cuts no pockets.');
    expect((await runDesignBin({ name: 'Open', set: room }, context)).content).not.toContain(
      'floor cuts no pockets'
    );
  });

  it.each([
    [
      [{ path: 'new.1', value: { shape: 'rectangle', x: 500, y: 10, width: 30, depth: 20 } }],
      /^pockets new\.1: The pocket would start off the floor, which is /,
    ],
    [
      [{ path: 'new.1', value: { shape: 'star', x: 5, y: 5, width: 30, depth: 20 } }],
      /^pockets new\.1: shape: /,
    ],
    [
      [{ path: 'nope.width', value: 12 }],
      /^pockets nope\.width: The floor has no pocket with the id "nope"\.$/,
    ],
    [
      [{ path: 'toolSet.1', value: { family: 'hexKey', units: 'metric', sizes: ['2'] } }],
      /^pockets toolSet\.1: Give a tool set in toolSet, /,
    ],
    [
      [{ path: 'applyFix.1', value: { id: 'nope' } }],
      /^pockets applyFix\.1: The floor has no pocket with the id "nope"\.$/,
    ],
  ])('refuses %j with the path and the reason', async (pockets, reason) => {
    const output = await runDesignBin({ name: 'Insert', set: room, pockets }, context);
    expect(output.isError).toBe(true);
    expect(output.content).toMatch(reason);
  });

  it("applies the editor's fix for a thin floor, and cleans an outline", async () => {
    const flat = [
      { path: 'width', value: 3 },
      { path: 'depth', value: 2 },
      { path: 'height', value: 4 },
      { path: 'base.style', value: 'flat' },
    ];
    const wavy = 'M0 0 L10 0.3 L20 0 L30 0.2 L40 0 L40 30 L20 30.4 L0 30 Z';
    const tall = await runDesignBin(
      {
        name: 'Insert',
        set: flat,
        pockets: [
          {
            path: 'new.1',
            value: { shape: 'rectangle', x: 10, y: 10, width: 30, depth: 20, cutDepth: 20.5 },
          },
          { path: 'new.2', value: { shape: 'path', x: 60, y: 10, d: wavy } },
        ],
      },
      context
    );
    const lower = [{ path: 'height', value: 3 }];
    const thin = await runDesignBin({ name: 'Insert', base: tall.data?.link, set: lower }, context);
    expect(thin.data?.findings.map((f) => f.code)).toEqual(['pocketThinFloor', 'pocketCutShort']);

    const unfixable = await runDesignBin(
      {
        name: 'Insert',
        base: tall.data?.link,
        set: lower,
        pockets: [{ path: 'applyFix.1', value: { id: 'pocket-2' } }],
      },
      context
    );
    expect(unfixable.content).toMatch(/^pockets applyFix\.1: .* offer no fix for "pocket-2"/);

    const output = await runDesignBin(
      {
        name: 'Insert',
        base: tall.data?.link,
        set: lower,
        pockets: [
          { path: 'applyFix.1', value: { id: 'pocket-1' } },
          { path: 'smooth.1', value: { id: 'pocket-2', simplify: 1 } },
        ],
      },
      context
    );
    expect(output.isError, output.content.slice(0, 200)).toBe(false);
    expect(output.data?.findings).toEqual([]);
    expect(output.data?.floor).toMatchObject({ added: 0, changed: 2, removed: 0 });
    expect(output.data?.floor?.pockets[0]).toMatchObject({ id: 'pocket-1', cutDepth: 19.1 });
    const stored = (await designIn(output.data?.link ?? '')).params.cutouts as {
      path?: unknown[];
    }[];
    expect(stored[1].path?.length).toBeLessThan(8);

    const both = await runDesignBin(
      {
        name: 'Insert',
        base: output.data?.link,
        set: [],
        pockets: [
          { path: 'smooth.1', value: { id: 'pocket-2', simplify: 0.5 } },
          { path: 'center.1', value: {} },
        ],
      },
      context
    );
    expect(both.content).toMatch(
      /^pockets center\.1: Run cleanups and arrange ops in separate calls\./
    );
  });

  it('sets the options of the editor on a pocket, and lists them', async () => {
    const output = await runDesignBin(
      {
        name: 'Insert',
        set: room,
        pockets: [
          {
            path: 'new.1',
            value: {
              shape: 'rectangle',
              x: 10,
              y: 10,
              width: 30,
              depth: 20,
              cornerRadius: 4,
              chamferWidth: 1,
              entryProfile: 'round',
            },
          },
          {
            path: 'new.2',
            value: { shape: 'circle', x: 60, y: 12, width: 16, depth: 16, clearance: 0.6 },
          },
          { path: 'pocket-2.keepApart', value: true },
        ],
      },
      context
    );
    expect(output.isError, output.content.slice(0, 200)).toBe(false);
    expect(designBinData.strict().safeParse(output.data).success).toBe(true);
    expect(output.data?.floor?.pockets).toMatchObject([
      { id: 'pocket-1', cornerRadius: 4, chamferWidth: 1, entryProfile: 'round' },
      { id: 'pocket-2', clearance: 0.6, keepApart: true },
    ]);
    expect(output.content).toContain('corners rounded 4 mm, top edge rounded 1 mm');
    expect(output.content).toContain('kept apart from other pockets');
    const stored = (await designIn(output.data?.link ?? '')).params.cutouts;
    expect(stored).toMatchObject([
      { cornerRadius: 4, chamferWidth: 1, entryProfile: 'round' },
      { clearance: 0.6, keepApart: true },
    ]);

    const plain = await runDesignBin(
      {
        name: 'Insert',
        set: [],
        base: output.data?.link,
        pockets: [
          { path: 'pocket-1.entryProfile', value: 'chamfer' },
          { path: 'pocket-2.keepApart', value: null },
        ],
      },
      context
    );
    const [first, second] = (await designIn(plain.data?.link ?? '')).params.cutouts as Record<
      string,
      unknown
    >[];
    expect(first).not.toHaveProperty('entryProfile');
    expect(second).not.toHaveProperty('keepApart');
    expect(plain.content).toContain('top edge beveled 1 mm');

    const refused = await runDesignBin(
      {
        name: 'Insert',
        set: [],
        base: output.data?.link,
        pockets: [{ path: 'pocket-1.cornerRadius', value: 11 }],
      },
      context
    );
    expect(refused.content).toMatch(
      /^pockets pocket-1\.cornerRadius: cornerRadius is in mm, from 0 to 10 for this pocket\.$/
    );
  });

  it('sets the depth mode, the floor and the lean of a pocket', async () => {
    const flat = [...room, { path: 'base.style', value: 'flat' }];
    const circle = { shape: 'circle', x: 10, y: 10, width: 16, depth: 16 };
    const output = await runDesignBin(
      {
        name: 'Insert',
        set: flat,
        pockets: [
          { path: 'new.1', value: { ...circle, depthMode: 'floor' } },
          { path: 'pocket-1.floorMm', value: 3 },
          { path: 'new.2', value: { ...circle, x: 40, depthMode: 'through' } },
          { path: 'new.3', value: { ...circle, x: 70, leanDeg: 30 } },
        ],
      },
      context
    );
    expect(output.isError, output.content.slice(0, 300)).toBe(false);
    const fill = output.data?.floor?.fillMm ?? 0;
    expect(output.data?.floor?.pockets).toMatchObject([
      { id: 'pocket-1', depthMode: 'floor', cutDepth: fill - 3 },
      { id: 'pocket-2', depthMode: 'through' },
      { id: 'pocket-3', depthMode: 'fixed', leanDeg: 30 },
    ]);

    const taller = await runDesignBin(
      {
        name: 'Insert',
        base: output.data?.link,
        set: [{ path: 'height', value: 8 }],
        listPockets: true,
      },
      context
    );
    const deeper = taller.data?.floor?.fillMm ?? 0;
    expect(deeper).toBeGreaterThan(fill);
    expect(taller.data?.floor?.pockets[0]).toMatchObject({ cutDepth: deeper - 3 });

    const refused = await runDesignBin(
      {
        name: 'Insert',
        base: output.data?.link,
        set: [],
        pockets: [{ path: 'pocket-3.depthMode', value: 'through' }],
      },
      context
    );
    expect(refused.content).toMatch(
      /^pockets pocket-3\.depthMode: A leaning pocket does not cut through\. Set leanDeg to 0 first\.$/
    );

    const both = await runDesignBin(
      {
        name: 'Insert',
        set: flat,
        pockets: [{ path: 'new.1', value: { ...circle, depthMode: 'through', leanDeg: 30 } }],
      },
      context
    );
    expect(both.content).toMatch(/^pockets new\.1: A pocket that cuts through does not lean\./);
  });

  it('places a finger cut beside a pocket, and makes a slot a finger cut', async () => {
    const tool = { shape: 'rectangle', x: 30, y: 30, width: 60, depth: 20, cutDepth: 12 };
    const output = await runDesignBin(
      {
        name: 'Chisel',
        set: room,
        pockets: [
          { path: 'new.1', value: tool },
          { path: 'fingerAccess.1', value: { id: 'pocket-1' } },
        ],
      },
      context
    );
    expect(output.isError, output.content.slice(0, 300)).toBe(false);
    expect(output.data?.floor).toMatchObject({ total: 2, added: 2 });
    expect(output.data?.floor?.pockets.at(-1)).toMatchObject({
      id: 'pocket-2',
      shape: 'slot',
      width: 20,
      finger: 'curved',
      cutDepth: 11,
    });
    expect(output.content).toContain('finger cut with a curved floor');
    const stored = (await designIn(output.data?.link ?? '')).params.cutouts as {
      parentGroups?: string[];
    }[];
    expect(stored[0].parentGroups).toHaveLength(1);
    expect(stored[1].parentGroups).toEqual(stored[0].parentGroups);

    const again = (path: string, value: unknown) =>
      runDesignBin(
        { name: 'Chisel', base: output.data?.link, set: [], pockets: [{ path, value }] },
        context
      );
    expect((await again('fingerAccess.1', { id: 'pocket-2' })).content).toMatch(
      /^pockets fingerAccess\.1: This pocket is a finger cut itself\./
    );
    expect((await again('pocket-1.finger', 'flat')).content).toMatch(
      /^pockets pocket-1\.finger: Only a slot or a circle is a finger cut\./
    );
    const flat = await again('pocket-2.finger', 'flat');
    expect(flat.data?.floor?.pockets.at(-1)).toMatchObject({ finger: 'flat' });
    const plain = await again('pocket-2.finger', null);
    expect(plain.data?.floor?.pockets.at(-1)).not.toHaveProperty('finger');

    const pair = await runDesignBin(
      {
        name: 'Two',
        set: [
          { path: 'width', value: 4 },
          { path: 'depth', value: 3 },
          { path: 'height', value: 6 },
        ],
        pockets: [
          { path: 'new.1', value: { ...tool, width: 40 } },
          { path: 'new.2', value: { ...tool, x: 100, width: 40 } },
          { path: 'fingerAccess.1', value: { id: 'pocket-1' } },
          { path: 'fingerAccess.2', value: { id: 'pocket-2' } },
        ],
      },
      context
    );
    expect(pair.isError, pair.content.slice(0, 300)).toBe(false);
    const bound = (await designIn(pair.data?.link ?? '')).params.cutouts as {
      id: string;
      parentGroups?: string[];
    }[];
    const container = (id: string) => bound.find((c) => c.id === id)?.parentGroups?.at(0);
    expect(container('pocket-3')).toBe(container('pocket-1'));
    expect(container('pocket-4')).toBe(container('pocket-2'));
    expect(container('pocket-1')).not.toBe(container('pocket-2'));

    const row = await runDesignBin(
      {
        name: 'Bits',
        set: room,
        pockets: [
          {
            path: 'new.1',
            value: {
              shape: 'circle',
              x: 8,
              y: 8,
              width: 10,
              depth: 10,
              repeat: { mode: 'grid', cols: 2, rows: 1, pitchX: 20, pitchY: 20 },
            },
          },
          { path: 'fingerAccess.1', value: { id: 'pocket-1' } },
        ],
      },
      context
    );
    expect(row.content).toMatch(/^pockets fingerAccess\.1: A pocket with a repeat takes no finger/);

    const corner = await runDesignBin(
      {
        name: 'Corner',
        set: [
          { path: 'width', value: 1 },
          { path: 'depth', value: 1 },
          { path: 'height', value: 6 },
        ],
        pockets: [
          { path: 'new.1', value: { shape: 'rectangle', x: 4, y: 4, width: 30, depth: 30 } },
          { path: 'fingerAccess.1', value: { id: 'pocket-1' } },
        ],
      },
      context
    );
    expect(corner.content).toMatch(/^pockets fingerAccess\.1: No side of the pocket has room/);
  });

  it('scoops the floor of a pocket, and makes a rectangle a cradle', async () => {
    const box = { shape: 'rectangle', x: 10, y: 10, width: 40, depth: 30, cutDepth: 12 };
    const output = await runDesignBin(
      {
        name: 'Cans',
        set: room,
        pockets: [
          { path: 'new.1', value: { ...box, scoop: 6 } },
          { path: 'new.2', value: { ...box, x: 60, cradle: true } },
        ],
      },
      context
    );
    expect(output.isError, output.content.slice(0, 300)).toBe(false);
    const [scooped, cradle] = output.data?.floor?.pockets ?? [];
    expect(scooped).toMatchObject({ id: 'pocket-1', scoop: 6 });
    expect(scooped).not.toHaveProperty('cradle');
    expect(cradle).toMatchObject({ id: 'pocket-2', cradle: true });
    expect(cradle).not.toHaveProperty('scoop');
    expect(output.content).toContain('floor scooped 6 mm');
    expect(output.content).toContain('a cradle, with an arc for a floor');

    const again = (path: string, value: unknown) =>
      runDesignBin(
        { name: 'Cans', base: output.data?.link, set: [], pockets: [{ path, value }] },
        context
      );
    expect((await again('pocket-1.scoop', 13)).content).toMatch(
      /^pockets pocket-1\.scoop: The scoop of this pocket is 12 mm at most/
    );
    expect((await again('pocket-2.scoop', 2)).content).toMatch(
      /^pockets pocket-2\.scoop: .*cradle/
    );
    const split = await again('pocket-1.scoop', { w: 8, d: 0, edges: { left: false } });
    expect((await designIn(split.data?.link ?? '')).params.cutouts).toMatchObject([
      {
        scoopRadiusW: 8,
        scoopRadiusD: 0,
        scoopEdges: { left: false, right: true, front: true, back: true },
      },
      { cradle: true },
    ]);
    expect(split.data?.floor?.pockets.at(0)).toMatchObject({ scoop: 8 });
    const sharp = { left: false, right: false, front: true, back: true };
    const none = await again('pocket-1.scoop', { w: 8, d: 0, edges: sharp });
    expect(none.data?.floor?.pockets.at(0)).not.toHaveProperty('scoop');
    const flat = await again('pocket-2.cradle', false);
    expect(flat.data?.floor?.pockets.at(1)).not.toHaveProperty('cradle');
  });

  it('opens the walls of the bin beside a pocket', async () => {
    const rule = { shape: 'rectangle', x: 0, y: 20, width: 60, depth: 20, cutDepth: 10 };
    const output = await runDesignBin(
      {
        name: 'Ruler',
        set: room,
        pockets: [
          {
            path: 'new.1',
            value: { ...rule, openSides: [{ side: 'left', widthMm: 12 }, { side: 'front' }] },
          },
        ],
      },
      context
    );
    expect(output.isError, output.content.slice(0, 300)).toBe(false);
    expect(output.data?.floor?.pockets.at(0)?.openSides).toEqual([
      { side: 'front', widthMm: 60, tunnel: false },
      { side: 'left', widthMm: 12, tunnel: false },
    ]);
    expect(output.content).toContain('open through the left wall, 12 mm wide');

    const again = (path: string, value: unknown) =>
      runDesignBin(
        { name: 'Ruler', base: output.data?.link, set: [], pockets: [{ path, value }] },
        context
      );
    const held = await again('pocket-1.openSides', [{ side: 'back', tunnel: true }]);
    expect(held.data?.floor?.pockets.at(0)?.openSides).toEqual([
      { side: 'back', widthMm: 60, tunnel: true },
    ]);
    expect(held.content).toContain('open through the back wall, 60 mm wide, under the wall top');
    const closed = await again('pocket-1.openSides', null);
    expect(closed.data?.floor?.pockets.at(0)).not.toHaveProperty('openSides');
    expect((await designIn(closed.data?.link ?? '')).params.cutouts).not.toHaveProperty(
      '0.openSides'
    );

    const ring = await runDesignBin(
      {
        name: 'Ring',
        set: room,
        pockets: [
          {
            path: 'new.1',
            value: {
              shape: 'rectangle',
              x: 70,
              y: 30,
              width: 30,
              depth: 10,
              repeat: { mode: 'radial', count: 4, radius: 20 },
              openSides: [{ side: 'front' }],
            },
          },
        ],
      },
      context
    );
    expect(ring.isError, ring.content.slice(0, 300)).toBe(false);
    expect(ring.data?.floor?.pockets.map((p) => p.openSides?.at(0)?.widthMm)).toEqual([
      30, 10, 30, 10,
    ]);

    const leaning = await runDesignBin(
      {
        name: 'Ruler',
        set: room,
        pockets: [
          { path: 'new.1', value: { ...rule, x: 20, leanDeg: 20, openSides: [{ side: 'left' }] } },
        ],
      },
      context
    );
    expect(leaning.content).toMatch(/^pockets new\.1: A leaning pocket opens no wall\./);
  });

  it('cuts the two sides of a line across a pocket to two depths', async () => {
    const tool = { shape: 'rectangle', x: 20, y: 20, width: 60, depth: 20, cutDepth: 12 };
    const line = { a: [10, -20], b: [10, 20] };
    const output = await runDesignBin(
      {
        name: 'Driver',
        set: room,
        pockets: [{ path: 'new.1', value: { ...tool, split: { ...line, cutDepth: 5 } } }],
      },
      context
    );
    expect(output.isError, output.content.slice(0, 300)).toBe(false);
    expect(output.data?.floor?.pockets.at(0)).toMatchObject({ cutDepth: 12, splitDepth: 5 });
    expect(output.content).toContain('12 mm deep on one side of its split line and 5 mm');

    const again = (path: string, value: unknown) =>
      runDesignBin(
        { name: 'Driver', base: output.data?.link, set: [], pockets: [{ path, value }] },
        context
      );
    const held = await again('pocket-1.split', { ...line, floorMm: 20 });
    const stored = (await designIn(held.data?.link ?? '')).params.cutouts as {
      split?: { cutDepth: number; depthMode?: string; floorMm?: number };
    }[];
    expect(stored[0].split).toMatchObject({ depthMode: 'floor', floorMm: 20 });
    // The floor of side B sits lower than the pocket's own, so side B is now the deep side.
    expect(stored[0].split?.cutDepth).toBeGreaterThan(12);
    expect(held.data?.floor?.pockets.at(0)).toMatchObject({
      cutDepth: stored[0].split?.cutDepth,
      splitDepth: 12,
    });

    expect(
      (await again('pocket-1.split', { a: [40, -20], b: [40, 20], cutDepth: 5 })).content
    ).toMatch(/^pockets pocket-1\.split: The line from a to b must cross the outline/);
    const whole = await again('pocket-1.split', null);
    expect(whole.data?.floor?.pockets.at(0)).toMatchObject({ cutDepth: 12, splitDepth: null });
  });

  it('changes the count of sides of a polygon on the floor', async () => {
    const nut = { shape: 'polygon', x: 20, y: 20, width: 11.547, depth: 10, sides: 6 };
    const output = await runDesignBin(
      designBinInput.parse({
        name: 'Nuts',
        set: room,
        pockets: [{ path: 'new.1', value: nut }],
      }),
      context
    );
    expect(output.isError, output.content.slice(0, 300)).toBe(false);
    expect(output.data?.floor?.pockets.at(0)).toMatchObject({ shape: 'polygon', sides: 6 });
    expect(output.content).toContain('polygon of 6 sides');

    const eight = await runDesignBin(
      designBinInput.parse({
        name: 'Nuts',
        base: output.data?.link,
        set: [],
        pockets: [{ path: 'pocket-1.sides', value: 8 }],
      }),
      context
    );
    expect(eight.isError, eight.content.slice(0, 300)).toBe(false);
    const made = eight.data?.floor?.pockets.at(0);
    expect(made).toMatchObject({ sides: 8, depth: 10, y: 20 });
    expect((made?.x ?? 0) + (made?.width ?? 0) / 2).toBeCloseTo(20 + 11.547 / 2, 2);
    expect(made?.width).not.toBeCloseTo(11.547, 2);
  });

  it('gives a link that opens the export dialog, when the call asks for a format', async () => {
    const plain = await runDesignBin(designBinInput.parse({ name: 'Tray', set: room }), context);
    expect(plain.data).not.toHaveProperty('exportLink');
    expect(plain.content).not.toContain('export dialog');

    const output = await runDesignBin(
      designBinInput.parse({ name: 'Tray', set: room, exportFormat: '3mf' }),
      context
    );
    const { link, exportLink } = output.data ?? {};
    expect(exportLink).toBe(link?.replace('/designer#', '/designer?export=3mf#'));
    expect(output.content).toContain(`For the 3MF file, give the person this link.`);
    expect(output.content).toContain(exportLink);
    expect(designBinData.safeParse(output.data).success).toBe(true);

    const again = await runDesignBin(
      designBinInput.parse({ name: 'Tray', base: exportLink, exportFormat: 'step' }),
      context
    );
    expect(again.isError, again.content.slice(0, 300)).toBe(false);
    expect(again.data?.link).toBe(link);
    expect(again.data?.exportLink).toContain('/designer?export=step#design=');
    expect(designBinInput.safeParse({ name: 'Tray', set: room, exportFormat: 'obj' }).success).toBe(
      false
    );
  });

  describe('with a print file service', () => {
    const asked: { file: string; format: DesignExportFormat }[] = [];
    const filing = {
      ...context,
      printFileLink: async (file: string, format: DesignExportFormat) => {
        asked.push({ file, format });
        return `https://example.test/api/bin-files/${asked.length}`;
      },
    };
    beforeEach(() => {
      asked.length = 0;
    });

    it('gives a download link for a design file that the server makes the file from', async () => {
      const output = await runDesignBin(
        designBinInput.parse({ name: 'Tray', set: room, exportFormat: 'stl' }),
        filing
      );
      expect(output.isError, output.content.slice(0, 300)).toBe(false);
      expect(designBinData.strict().safeParse(output.data).success).toBe(true);
      const { fileLink, exportLink } = output.data ?? {};
      expect(fileLink).toBe('https://example.test/api/bin-files/1');
      expect(output.content).toContain(`${fileLink}`);
      expect(output.content).toContain(`${exportLink}`);
      expect(asked.map(({ format }) => format)).toEqual(['stl']);
      const made = expectOk(designForFiles(asked[0]?.file ?? ''));
      expect(made.name).toBe('Tray');
      expect(made.params).toMatchObject({ width: 3, depth: 2, height: 6 });
    });

    it('sends each pocket of a tool set in the file, not the recipe of the link', async () => {
      const output = await runDesignBin(
        {
          name: 'Hex keys',
          set: [],
          toolSet: { family: 'hexKey', units: 'metric', sizes: ['2', '3', '4'] },
          exportFormat: '3mf',
        },
        filing
      );
      expect(output.isError, output.content.slice(0, 300)).toBe(false);
      const sent = JSON.parse(asked[0]?.file ?? '{}') as Record<string, unknown>;
      expect(sent).not.toHaveProperty('toolSets');
      const made = expectOk(designForFiles(asked[0]?.file ?? ''));
      const cutouts = (output.design?.params.cutouts ?? []) as unknown[];
      expect(cutouts.length).toBeGreaterThan(0);
      expect(made.params.cutouts).toHaveLength(cutouts.length);
    });

    it('asks for a 3MF file for a design that shows colors, as the export dialog does', async () => {
      const output = await runDesignBin(
        designBinInput.parse({
          name: 'Tray',
          set: [
            ...room,
            { path: 'featureColors.enabled', value: true },
            { path: 'featureColors.body', value: '#ff0000' },
          ],
          exportFormat: 'stl',
        }),
        filing
      );
      expect(output.isError, output.content.slice(0, 300)).toBe(false);
      expect(asked.map(({ format }) => format)).toEqual(['3mf']);
      expect(output.content).toContain('For the 3MF file');
      expect(output.content).toContain('STL and STEP files carry no colors');
    });

    it('asks for no file without a format, and keeps the export dialog when none comes', async () => {
      const plain = await runDesignBin(designBinInput.parse({ name: 'Tray', set: room }), filing);
      expect(plain.data).not.toHaveProperty('fileLink');
      expect(asked).toEqual([]);

      const off = await runDesignBin(
        designBinInput.parse({ name: 'Tray', set: room, exportFormat: 'step' }),
        { ...context, printFileLink: async () => null }
      );
      expect(off.data).not.toHaveProperty('fileLink');
      expect(off.content).toContain('For the STEP file, give the person this link.');
    });
  });

  it('repeats a pocket in rows and columns, and takes the repeat away', async () => {
    const hole = { shape: 'circle', x: 8, y: 8, width: 10, depth: 10 };
    const repeat = { mode: 'grid', cols: 5, rows: 3, pitchX: 20, pitchY: 20 };
    const output = await runDesignBin(
      { name: 'Bits', set: room, pockets: [{ path: 'new.1', value: { ...hole, repeat } }] },
      context
    );
    expect(output.isError, output.content.slice(0, 300)).toBe(false);
    expect(output.data?.floor).toMatchObject({ total: 15, added: 1 });
    expect(output.data?.floor?.pockets.at(-1)).toMatchObject({
      id: 'pocket-1',
      x: 88,
      y: 48,
      repeat: { index: 15, of: 15 },
    });
    expect(output.data?.findings.filter((f) => f.severity === 'problem')).toEqual([]);

    const named = await runDesignBin(
      {
        name: 'Bits',
        base: output.data?.link,
        set: [],
        pockets: [
          { path: 'pocket-1.repeat', value: { ...repeat, labels: ['PH0', 'PH1', 'PH2'] } },
          { path: 'pocket-1.label', value: 'bit' },
        ],
      },
      context
    );
    expect(named.isError, named.content.slice(0, 300)).toBe(false);
    const top = named.data?.floor?.pockets.filter((p) => p.y === 48).sort((m, n) => m.x - n.x);
    expect(top?.map((p) => p.label)).toEqual(['PH0', 'PH1', 'PH2', 'bit', 'bit']);

    const names = Array.from({ length: 49 }, (_, i) => `n${i + 1}`);
    const dense = { mode: 'grid', cols: 7, rows: 7, pitchX: 6, pitchY: 6, labels: names };
    const small = { ...hole, width: 4, depth: 4 };
    const full = await runDesignBin(
      designBinInput.parse({
        name: 'Bits',
        set: room,
        pockets: [
          { path: 'new.1', value: { ...small, repeat: dense } },
          { path: 'pocket-1.repeat', value: dense },
        ],
      }),
      context
    );
    expect(full.isError, full.content.slice(0, 300)).toBe(false);
    expect(new Set(full.data?.floor?.pockets.map((p) => p.label))).toEqual(new Set(names));
    const bad = (value: unknown) =>
      designBinInput.safeParse({ name: 'Bits', set: room, pockets: [{ path: 'new.1', value }] })
        .success;
    expect(bad({ ...small, repeat: { ...dense, labels: [...names, 7] } })).toBe(false);
    expect(bad({ ...small, repeat: { ...dense, labels: Array<string>(401).fill('a') } })).toBe(
      false
    );
    expect(bad({ ...small, tags: names, repeat: dense })).toBe(false);
    expect(bad({ ...small, repeat: { ...dense, repeat: dense } })).toBe(false);

    const wide = await runDesignBin(
      {
        name: 'Bits',
        base: output.data?.link,
        set: [],
        pockets: [{ path: 'pocket-1.repeat', value: { ...repeat, cols: 9 } }],
      },
      context
    );
    expect(wide.content).toMatch(/^pockets pocket-1\.repeat: From where the pocket stands/);

    const crowd = Array.from({ length: 3 }, (_, i) => ({
      path: `new.${i + 1}`,
      value: { ...hole, repeat: { mode: 'grid', cols: 50, rows: 4, pitchX: 1, pitchY: 1 } },
    }));
    const many = await runDesignBin(
      { name: 'Bits', set: room, pockets: [...crowd, { path: 'center.1', value: {} }] },
      context
    );
    expect(many.content).toMatch(
      /^pockets new\.3: A design has 400 pocket copies at most, and its other pockets make 400\./
    );

    const single = await runDesignBin(
      {
        name: 'Bits',
        base: output.data?.link,
        set: [],
        pockets: [{ path: 'pocket-1.repeat', value: null }],
      },
      context
    );
    expect(single.data?.floor).toMatchObject({ total: 1 });
    expect((await designIn(single.data?.link ?? '')).params.cutouts).not.toHaveProperty('0.array');
  });

  it('cuts a pocket from an outline of points and from SVG path data', async () => {
    const outline = [
      [0, 0],
      [40, 0],
      [40, 12],
      [14, 12],
      [14, 30],
      [0, 30],
    ];
    const ring = 'M0 0 H30 V30 H0 Z M10 10 V20 H20 V10 Z';
    const output = await runDesignBin(
      {
        name: 'Insert',
        set: room,
        pockets: [
          {
            path: 'new.1',
            value: { shape: 'path', x: 10, y: 10, points: outline, label: 'Square' },
          },
          { path: 'new.2', value: { shape: 'path', x: 70, y: 20, d: ring } },
        ],
      },
      context
    );
    expect(output.isError).toBe(false);
    expect(designBinData.strict().safeParse(output.data).success).toBe(true);
    expect(
      output.data?.floor?.pockets.map(({ id, shape, x, y, width, depth }) => ({
        id,
        shape,
        x,
        y,
        width,
        depth,
      }))
    ).toEqual([
      { id: 'pocket-1', shape: 'path', x: 10, y: 10, width: 40, depth: 30 },
      { id: 'pocket-2', shape: 'path', x: 70, y: 20, width: 30, depth: 30 },
    ]);
    const stored = (await designIn(output.data?.link ?? '')).params.cutouts as {
      path?: unknown[];
      holes?: unknown[][];
    }[];
    expect(stored[0].path).toHaveLength(6);
    expect(stored[1].holes).toHaveLength(1);
    expect(output.data?.findings.filter((f) => f.severity === 'problem')).toEqual([]);

    const moved = await runDesignBin(
      {
        name: 'Insert',
        set: [],
        base: output.data?.link,
        pockets: [{ path: 'pocket-1.x', value: 20 }],
      },
      context
    );
    expect(moved.data?.floor?.pockets[0]).toMatchObject({ id: 'pocket-1', x: 20, width: 40 });
  });

  describe('with a photo scan', () => {
    const SCAN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const box = (units: string, w: number, d: number): string =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${d}"${units}><path d="M0 0 L${w} 0 L${w} ${d} L0 ${d} Z"/></svg>`;
    const wrench = box(' data-scan-units="mm"', 120, 24);
    const read: string[] = [];
    const scanned = (photos: string[]) => ({
      ...context,
      scanPhotos: async (scans: readonly string[]) => {
        read.push(...scans);
        return new Map(scans.filter((scan) => scan === SCAN).map((scan) => [scan, photos]));
      },
    });
    const traced = (trace: string, extra: Record<string, unknown> = {}): DesignBinInput =>
      designBinInput.parse({
        name: 'Wrench',
        set: [...room, { path: 'width', value: 5 }],
        pockets: [{ path: 'new.1', value: { shape: 'path', x: 10, y: 10, trace, ...extra } }],
      });

    beforeEach(() => {
      read.length = 0;
    });

    it('cuts the outline of a scanned tool, with the fit that the editor gives a scan', async () => {
      const output = await runDesignBin(traced(`${SCAN}.p1.t1`), scanned([wrench]));
      expect(output.isError).toBe(false);
      expect(read).toEqual([SCAN]);
      expect(output.data?.floor?.pockets[0]).toMatchObject({ shape: 'path', x: 10, y: 10 });
      expect(output.data?.floor?.pockets[0].width).toBeCloseTo(120, 0);
      expect(output.data?.floor?.pockets[0].depth).toBeCloseTo(24, 0);
      const [cutout] = (await designIn(output.data?.link ?? '')).params.cutouts as {
        clearance?: number;
        chamferWidth?: number;
      }[];
      expect(cutout.clearance).toBeGreaterThan(0);
      expect(cutout.chamferWidth).toBeGreaterThan(0);
    });

    it('sizes the trace of a photo with no scale by lengthMm, and asks for it when it is missing', async () => {
      const photo = box('', 600, 120);
      const sized = await runDesignBin(
        traced(`${SCAN}.p1.t1`, { lengthMm: 150 }),
        scanned([photo])
      );
      expect(sized.data?.floor?.pockets[0].width).toBeCloseTo(150, 0);
      expect(sized.data?.floor?.pockets[0].depth).toBeCloseTo(30, 0);
      const unsized = await runDesignBin(traced(`${SCAN}.p1.t1`), scanned([photo]));
      expect(unsized.isError).toBe(true);
      expect(unsized.content).toContain('Give lengthMm');
    });

    it('refuses a trace of a scan that is gone or of a tool that it does not hold', async () => {
      const gone = await runDesignBin(
        traced('9b2f4c1e-0d3a-4e5f-8a6b-7c8d9e0f1a2b.p1.t1'),
        scanned([wrench])
      );
      expect(gone.content).toContain('No open photo scan holds an outline with that trace');
      const past = await runDesignBin(traced(`${SCAN}.p1.t2`), scanned([wrench]));
      expect(past.content).toContain('No open photo scan holds an outline with that trace');
    });

    it('refuses a scan trace where the door reads no scans', async () => {
      const output = await runDesignBin(traced(`${SCAN}.p1.t1`), context);
      expect(output.isError).toBe(true);
      expect(output.content).toContain('keeps no photo traces');
    });
  });

  it('takes an outline at each of its limits, and refuses one past them', async () => {
    const circle = (count: number, r: number, cx = r, cy = r): number[][] =>
      Array.from({ length: count }, (_, i) => {
        const a = (2 * Math.PI * i) / count;
        return [Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))];
      });
    const square = (x: number, y: number, side: number): number[][] => [
      [x, y],
      [x + side, y],
      [x + side, y + side],
      [x, y + side],
    ];
    const dots = Array.from({ length: 64 }, (_, i) =>
      square(4 + (i % 8) * 9, 4 + Math.floor(i / 8) * 9, 3)
    );
    const teeth = Array.from({ length: 60 }, (_, i) => `L${i + 1} ${i % 2 === 0 ? 40 : 39}`);
    const d = `M0 0 ${teeth.join(' ')} L60 0 Z`.padEnd(401, ' ');
    const cut = async (value: Record<string, unknown>) => {
      const output = await runDesignBin(
        {
          name: 'Insert',
          set: [
            { path: 'width', value: 6 },
            { path: 'depth', value: 4 },
            { path: 'height', value: 6 },
          ],
          pockets: [{ path: 'new.1', value: { shape: 'path', x: 5, y: 5, ...value } }],
        },
        context
      );
      expect(output.isError, output.content.slice(0, 200)).toBe(false);
      const stored = (await designIn(output.data?.link ?? '')).params.cutouts as {
        path: unknown[];
        holes?: unknown[][];
      }[];
      return stored[0];
    };
    expect((await cut({ points: circle(200, 60) })).path).toHaveLength(200);
    expect((await cut({ points: square(0, 0, 80), holes: dots })).holes).toHaveLength(64);
    expect((await cut({ d })).path).toHaveLength(62);

    for (const [value, limit] of [
      [{ points: circle(201, 60) }, '200 points in a ring'],
      [{ points: square(0, 0, 80), holes: [...dots, square(76, 76, 3)] }, '64 rings in holes'],
      [{ d: d.padEnd(8001, ' ') }, '8000 characters in d'],
    ] as const) {
      const over = designBinInput.safeParse({
        name: 'Insert',
        pockets: [{ path: 'new.1', value: { shape: 'path', x: 5, y: 5, ...value } }],
      });
      expect(JSON.stringify(over.error?.issues)).toContain(limit);
    }
  });

  it('refuses an outline that crosses itself, with its path', async () => {
    const bow = [
      [0, 0],
      [30, 0],
      [0, 30],
      [30, 30],
    ];
    const output = await runDesignBin(
      {
        name: 'Insert',
        set: room,
        pockets: [{ path: 'new.1', value: { shape: 'path', x: 5, y: 5, points: bow } }],
      },
      context
    );
    expect(output.isError).toBe(true);
    expect(output.content).toMatch(/^pockets new\.1: A ring of the outline crosses itself/);
  });

  it('refuses pockets in a bin whose style the call sets to one that is not solid', async () => {
    const output = await runDesignBin(
      { name: 'Insert', set: [...room, { path: 'style', value: 'standard' }], pockets: two },
      context
    );
    expect(output.isError).toBe(true);
    expect(output.content).toMatch(/^pockets: The design is not a solid bin after these settings/);
  });

  it('changes and lists no pocket of a design with more copies than the limit', async () => {
    const solid = await runDesignBin({ name: 'Insert', set: room, pockets: [two[0]] }, context);
    const base = await designIn(solid.data?.link ?? '');
    const repeat = { mode: 'grid', cols: 21, rows: 20, pitchX: 3, pitchY: 3 };
    const cutouts = [
      { ...createDefaultCutout('a', 'rectangle', 5, 5, 2, 2), array: repeat },
      createDefaultCutout('b', 'rectangle', 6.5, 5, 2, 2),
    ];
    const link = expectOk(
      designLinkUrl(context.origin, { name: 'Insert', params: { ...base.params, cutouts } })
    );
    const output = await runDesignBin(
      { name: 'Insert', set: [], base: link, pockets: [{ path: 'a.x', value: 6 }] },
      context
    );
    expect(output.isError).toBe(true);
    expect(output.content).toMatch(/^pockets: The design has more than 400 pocket copies/);

    const removed = await runDesignBin(
      { name: 'Insert', set: [], base: link, pockets: [{ path: 'b', value: null }] },
      context
    );
    expect(removed.data?.floor).toMatchObject({ removed: 1, total: 400 });
    const full = await runDesignBin(
      {
        name: 'Insert',
        set: [],
        base: removed.data?.link,
        pockets: [
          { path: 'new.1', value: { shape: 'rectangle', x: 90, y: 60, width: 10, depth: 10 } },
        ],
      },
      context
    );
    expect(full.content).toMatch(/^pockets: These changes leave more than 400 pocket copies/);
    const centered = await runDesignBin(
      { name: 'Insert', set: [], base: removed.data?.link, pockets: [{ path: 'a.x', value: 6 }] },
      context
    );
    expect(designBinData.strict().safeParse(centered.data).success).toBe(true);

    const read = await runDesignBin(
      { name: 'Insert', set: [], base: link, listPockets: true },
      context
    );
    expect(read.isError).toBe(false);
    expect(read.data?.floor).toBeUndefined();
    expect(read.content).toContain('so the result lists no pocket.');
  });

  it('gives the settings that make room when an arrange tool needs a larger bin', async () => {
    const wide = { shape: 'rectangle', x: 5, y: 5, width: 60, depth: 30 };
    const output = await runDesignBin(
      {
        name: 'Tight',
        set: [
          { path: 'width', value: 2 },
          { path: 'depth', value: 1 },
          { path: 'height', value: 6 },
        ],
        pockets: [
          { path: 'new.1', value: wide },
          { path: 'new.2', value: { ...wide, y: 6 } },
          { path: 'arrange.1', value: {} },
        ],
      },
      context
    );
    expect(output.isError).toBe(true);
    expect(output.content).toMatch(
      /To make room, give these in set in the same call: \[\{"path":"width"/
    );
  });
});
