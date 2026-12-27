import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import {
  BOWL_BIN,
  OPEN_LAYOUT_ID,
  PLAN_PREVIEW_ID,
  SCREW_BIN,
  SIX_ROOM_BIN,
  SPOON_BIN,
  THREE_SIZES,
  TOOL_PLAN,
  WORKBENCH,
  WORKBENCH_L_SHAPE,
  appCode,
  createdDesigns,
  openedLayout,
} from './appFixtures';
import type { AppLayout } from './appFixtures';
import { GOLDEN } from './golden';

describe('the shaped workbench', () => {
  it('opens with its shape in A10, reads a grid shift, and takes a 5 mm shift to the right', async () => {
    const a10 = GOLDEN.find((golden) => golden.id === 'A10');
    expect(a10?.reader?.shape).toBe(WORKBENCH_L_SHAPE);
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.ok || !built.value) throw new Error('the workbench does not build');
    const layout = code.withOutline(built.value.layout, WORKBENCH_L_SHAPE);
    expect(code.summarizeLayout(layout).gridShift).toMatchObject({ gridShiftX: 0, gridShiftY: 0 });
    const prepared = code.prepareChanges(
      { id: OPEN_LAYOUT_ID, layout },
      {
        summary: 'Move the grid',
        ops: [{ op: 'setGridShift', x: 5 }],
      }
    );
    expect(prepared.kind).toBe('preview');
  });

  it('opens with its shape in BP07, and takes a grid shift as the baseplate page does', async () => {
    const bp07 = GOLDEN.find((golden) => golden.id === 'BP07');
    expect(bp07?.reader?.shape).toBe(WORKBENCH_L_SHAPE);
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.ok || !built.value) throw new Error('the workbench does not build');
    const layout = code.withOutline(built.value.layout, WORKBENCH_L_SHAPE);
    expect(code.readBaseplate(layout).baseplate?.gridShift).toMatchObject({
      gridShiftX: 0,
      gridShiftY: 0,
    });
    const prepared = code.prepareBaseplate(layout, {
      summary: 'Even gaps',
      set: [
        { path: 'gridShiftX', value: 3 },
        { path: 'gridShiftY', value: -2 },
      ],
    });
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(prepared.shift).toEqual({ x: 3, y: -2 });
    const applied = code.withBaseplate(layout, prepared.params, prepared.shift);
    expect(code.readBaseplate(applied).baseplate?.gridShift).toMatchObject({
      gridShiftX: 3,
      gridShiftY: -2,
    });
  });
});

describe('the centering of the grid', () => {
  it('drops a half cell from the layout, and puts the bins that leave in the stash', async () => {
    const code = await appCode();
    const built = code.buildPlanLayout({
      title: 'Desk drawer',
      grid: { width: 4.5, depth: 3, height: 6 },
      bins: [
        { label: 'Tray', width: 4, depth: 3, height: 3 },
        { label: 'Pens', width: 0.5, depth: 1, height: 3 },
      ],
    });
    if (!built.ok || !built.value) throw new Error('the drawer does not build');
    const { layout } = built.value;
    const input = { summary: 'Whole cells', center: 'wholeCells' };
    const prepared = code.prepareBaseplate(layout, input);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(prepared.drawer).toMatchObject({ width: 4, depth: 3 });
    const applied = code.withBaseplate(
      layout,
      prepared.params,
      prepared.shift,
      prepared.lowProfileBase,
      { drawer: prepared.drawer ?? null }
    );
    const summary = code.summarizeLayout(applied);
    expect(summary.grid).toMatchObject({ width: 4, depth: 3 });
    expect(summary.bins.map((bin) => bin.label)).toEqual(['Tray']);
    expect(summary.stashed.map((bin) => bin.label)).toEqual(['Pens']);
  });

  it('fits the bins to equal margins, and counts the offer from there, as the panel does', async () => {
    const code = await appCode();
    const built = code.buildPlanLayout({
      title: 'Desk drawer',
      grid: { width: 4.5, depth: 3, height: 6 },
      bins: [{ label: 'Knife', width: 1, depth: 1, height: 6 }],
    });
    if (!built.ok || !built.value) throw new Error('the drawer does not build');
    const plain = built.value.layout as unknown as {
      drawer: object;
      bins: readonly object[];
    };
    // Only the overhang keeps it upright, and its support has no room at the edge of the drawer.
    const held = {
      x: 0,
      y: 0,
      slant: { angleDeg: 45, side: 'left', endSupport: true },
      overhang: { enabled: true, left: 21, right: 0, front: 0, back: 0 },
    };
    const layout = {
      ...plain,
      drawer: { ...plain.drawer, fractionalEdgeX: 'start' },
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingBack: 8 },
      bins: plain.bins.map((bin) => ({ ...bin, ...held })),
    } as unknown as AppLayout;
    const input = { summary: 'Equal margins', center: 'equalMargins' };
    const prepared = code.prepareBaseplate(layout, input);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(prepared.wholeCells).toMatchObject({ width: 4, stashed: 0 });
    const applied = code.withBaseplate(layout, prepared.params, undefined, undefined, {
      drawer: null,
    });
    expect(code.summarizeLayout(applied).stashed.map((bin) => bin.label)).toEqual(['Knife']);
  });
});

describe('the rename of the open layout', () => {
  it('opens the workbench in A15, which takes rename_item with its id, as the panel does', async () => {
    const a15 = GOLDEN.find((golden) => golden.id === 'A15');
    expect(a15).toMatchObject({ group: 'app', door: 'app', page: 'app/layout' });
    expect(a15?.turns).toEqual(['Rename this layout to Garage drawer.']);
    expect(a15?.reader).toMatchObject({ open: WORKBENCH, changes: 'apply' });
    expect(a15?.expect).toContain(`rename_item with kind layout, id ${OPEN_LAYOUT_ID}`);
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.ok || !built.value) throw new Error('the workbench does not build');
    const name = code.summarizeLayout(built.value.layout).name;
    const prepared = code.prepareRename(
      { layouts: [{ id: OPEN_LAYOUT_ID, name }], designs: [] },
      { kind: 'layout', id: OPEN_LAYOUT_ID, name: 'Garage drawer' }
    );
    expect(prepared).toEqual({
      kind: 'preview',
      renames: [{ kind: 'layout', id: OPEN_LAYOUT_ID, from: name, to: 'Garage drawer' }],
    });
    const renamed = code.withName(built.value.layout, 'Garage drawer');
    expect(code.summarizeLayout(renamed).name).toBe('Garage drawer');
  });
});

describe('the workbench in BP08', () => {
  it('takes a Low-profile base as the baseplate page does, and reads it after Apply', async () => {
    const bp08 = GOLDEN.find((golden) => golden.id === 'BP08');
    expect(bp08?.reader).toMatchObject({ open: WORKBENCH, changes: 'apply' });
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.ok || !built.value) throw new Error('the workbench does not build');
    const { layout } = built.value;
    expect(code.readBaseplate(layout).baseplate?.lowProfileBase).toBeUndefined();
    const prepared = code.prepareBaseplate(layout, {
      summary: 'Low profile',
      set: [{ path: 'lowProfileBase', value: true }],
    });
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(prepared.lowProfileBase).toBe(true);
    const applied = code.withBaseplate(
      layout,
      prepared.params,
      prepared.shift,
      prepared.lowProfileBase
    );
    expect(code.readBaseplate(applied).baseplate?.lowProfileBase).toBe(true);
  });
});

describe('the unsaved plan', () => {
  it('opens in A13 as a plan, which takes changes in place, under the shared preview id', async () => {
    const a13 = GOLDEN.find((golden) => golden.id === 'A13');
    expect(a13?.reader).toMatchObject({ open: TOOL_PLAN, unsavedPlan: true, changes: 'apply' });
    expect(PLAN_PREVIEW_ID).toBe(SHARED_PREVIEW_ID);
    const code = await appCode();
    const built = code.buildPlanLayout(TOOL_PLAN);
    if (!built.ok || !built.value) throw new Error('the tool plan does not build');
    const { layout } = built.value;
    const long = code.summarizeLayout(layout).bins.find((bin) => bin.label === 'Long bin');
    expect(long).toMatchObject({ width: 2, depth: 6 });
    const input = { summary: 'Add a layer', ops: [{ op: 'addLayer', ref: 'top' }] };
    const plan = openedLayout(layout, true);
    expect(plan).toMatchObject({ id: SHARED_PREVIEW_ID, plan: true });
    expect(code.prepareChanges(plan, input).kind).toBe('preview');
    const { plan: _, ...shared } = plan;
    expect(code.prepareChanges(shared, input).kind).toBe('unavailable');
    expect(openedLayout(layout, false).id).toBe(OPEN_LAYOUT_ID);
  });
});

describe('the overlapping workbench', () => {
  it('opens A12 with two bins on one spot, and checks a fix of them as the panel does', async () => {
    const a12 = GOLDEN.find((golden) => golden.id === 'A12');
    const overlap = a12?.reader?.overlap;
    if (overlap === undefined) throw new Error('A12 has no overlap');
    const code = await appCode();
    const built = code.buildPlanLayout(WORKBENCH);
    if (!built.ok || !built.value) throw new Error('the workbench does not build');
    const clean = built.value.layout;
    expect(code.checkLayout(clean)).toEqual([]);
    const layout = code.withOverlap(clean, overlap);
    expect(code.checkLayout(layout)).toEqual([
      expect.objectContaining({
        code: 'binsOverlap',
        count: 2,
        names: expect.arrayContaining([overlap.bin, overlap.onto]),
      }),
    ]);
    expect(code.checkLayoutChange(layout, clean)).toEqual([
      expect.objectContaining({ code: 'binsOverlap', added: true }),
    ]);
    expect(code.checkLayoutChange(layout, layout)).toEqual([
      expect.objectContaining({ code: 'binsOverlap', added: false }),
    ]);
    expect(code.checkLayoutChange(clean, layout)).toEqual([]);
  });

  it('checks the fit on the print bed as the panel does', async () => {
    const code = await appCode();
    const built = code.buildPlanLayout({
      ...WORKBENCH,
      bins: [{ label: 'Long rail', width: 8, depth: 1, height: 3, category: 'Tools' }],
    });
    if (!built.ok || !built.value) throw new Error('the long rail does not build');
    const layout = built.value.layout;
    expect(code.checkLayout(layout)).toEqual([
      expect.objectContaining({ code: 'binsSplitForBed', names: ['Long rail'] }),
    ]);
    expect(code.checkLayoutChange(layout, layout)).toEqual([
      expect.objectContaining({ code: 'binsSplitForBed', added: false }),
    ]);
  });
});

describe('the settings tool', () => {
  it('opens A11 on the screw bin, with changes applied', () => {
    const a11 = GOLDEN.find((golden) => golden.id === 'A11');
    expect(a11).toMatchObject({ group: 'app', door: 'app', page: 'app/designer/shape' });
    expect(a11?.reader).toMatchObject({ design: SCREW_BIN, changes: 'apply' });
  });

  it('prepares measureUnit in on the app defaults, as the settings card does', async () => {
    const code = await appCode();
    const settings = code.appSettings();
    expect(settings.measureUnit).toBe('mm');
    const prepared = code.prepareAppearance(settings, {
      summary: 'Show sizes in inches',
      set: [{ path: 'measureUnit', value: 'in' }],
    });
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(prepared.next.measureUnit).toBe('in');
    expect(
      code.prepareAppearance(prepared.next, {
        summary: 'Show sizes in inches',
        set: [{ path: 'measureUnit', value: 'in' }],
      })
    ).toMatchObject({ kind: 'refused', data: { outcome: 'refused', path: null } });
  });

  it('reads the applied unit back, as read_my_settings does in the app', async () => {
    const code = await appCode();
    expect(code.readSettings(code.appSettings())).toMatchObject({
      measureUnit: 'mm',
      gridUnitMm: 42,
      heightUnitMm: 7,
    });
    const prepared = code.prepareAppearance(code.appSettings(), {
      summary: 'Show sizes in inches',
      set: [{ path: 'measureUnit', value: 'in' }],
    });
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(code.readSettings(prepared.next).measureUnit).toBe('in');
  });

  it('refuses a unit that the app lacks', async () => {
    const code = await appCode();
    const prepared = code.prepareAppearance(code.appSettings(), {
      summary: 'Show sizes in furlongs',
      set: [{ path: 'measureUnit', value: 'furlong' }],
    });
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'measureUnit' } });
  });
});

describe('the design tool', () => {
  it('refuses the low-profile base with the tools of the panel that set it', async () => {
    const code = await appCode();
    const prepared = code.prepareDesign(SCREW_BIN, {
      summary: 'Low profile',
      target: 'open',
      set: [{ path: 'base.lowProfile', value: true }],
    });
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringMatching(/propose_changes .*propose_baseplate_changes /) },
    });
  });
});

describe('the drawer of three bin sizes', () => {
  it('opens in A16 with bins of 3 sizes, and takes a design for each size in one call', async () => {
    const a16 = GOLDEN.find((golden) => golden.id === 'A16');
    expect(a16).toMatchObject({ group: 'app', door: 'app', page: 'app/layout' });
    expect(a16?.reader?.open).toBe(THREE_SIZES);
    const sizes = new Set(THREE_SIZES.bins.map((bin) => `${bin.width}x${bin.depth}`));
    expect(sizes.size).toBe(3);
    const code = await appCode();
    const size = (width: number, depth: number) => [
      { path: 'width', value: width },
      { path: 'depth', value: depth },
      { path: 'height', value: 6 },
    ];
    const prepared = code.prepareDesign(null, {
      summary: 'A design for each size',
      target: 'new',
      name: 'Bin 1x1',
      set: size(1, 1),
      more: [
        { name: 'Bin 2x1', set: size(2, 1) },
        { name: 'Bin 2x2', set: size(2, 2) },
      ],
    });
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
    expect(prepared.more?.map((design) => [design.name, design.params.width])).toEqual([
      ['Bin 2x1', 2],
      ['Bin 2x2', 2],
    ]);
    const [first, ...others] = createdDesigns(prepared.name, prepared.params, prepared.more);
    const listed = code.listDesigns(first, null, others);
    expect(listed.designs.map((design) => [design.id, design.name, design.open])).toEqual(
      expect.arrayContaining([
        ['new-design', 'Bin 1x1', true],
        ['new-design-2', 'Bin 2x1', false],
        ['new-design-3', 'Bin 2x2', false],
      ])
    );
    const third = others.find((design) => design.id === 'new-design-3');
    if (third === undefined) throw new Error('no third design');
    expect(code.readDesign(third, null, false)).toMatchObject({
      id: 'new-design-3',
      name: 'Bin 2x2',
      open: false,
    });
  });

  it('links the bins of A16 to the designs that the case made, and to no other id', async () => {
    const code = await appCode();
    const built = code.buildPlanLayout(THREE_SIZES);
    if (!built.ok || !built.value) throw new Error('the craft drawer does not build');
    const { layout } = built.value;
    const bins = (layout as unknown as { bins: readonly { id: string; label: string }[] }).bins;
    const idOf = (label: string) => bins.find((bin) => bin.label === label)?.id;
    const designs = createdDesigns('Bin 1x1', { width: 1, depth: 1, height: 6 }, [
      { name: 'Bin 2x2', params: { width: 2, depth: 2, height: 6 } },
    ]);
    const link = (label: string, design: string, saved = designs) =>
      code.prepareChanges(
        openedLayout(layout, false),
        {
          summary: 'Link the bins',
          ops: [{ op: 'updateBin', bin: { id: idOf(label) }, set: { design, height: 6 } }],
        },
        saved
      );

    const linked = link('Scissors', 'new-design-2');
    if (linked.kind !== 'preview') throw new Error(JSON.stringify(linked));
    const after = linked.result.layout;
    expect(after).toMatchObject({
      bins: expect.arrayContaining([
        expect.objectContaining({ label: 'Scissors', linkedDesignId: 'new-design-2', height: 6 }),
      ]),
    });
    expect(code.checkLayoutChange(after, layout, designs)).toEqual([]);
    expect(link('Beads', 'new-design').kind).toBe('preview');

    const refusal = (reason: string) => ({
      kind: 'refused',
      data: { reason: expect.stringContaining(reason) },
    });
    expect(link('Scissors', 'new-design')).toMatchObject(refusal('The design is 1 x 1 x 6'));
    expect(link('Scissors', 'new-design-9')).toMatchObject(refusal('No saved design has the id'));
    // A case that runs beside this one must not see its designs.
    const other = createdDesigns('Other', { width: 5, depth: 1, height: 3 });
    expect(link('Scissors', 'new-design-2', other)).toMatchObject(
      refusal('No saved design has the id')
    );
  });
});

describe('a bin linked to a design that the case made', () => {
  async function linked(size: { width: number; depth: number }, design: object) {
    const code = await appCode();
    const built = code.buildPlanLayout({
      ...WORKBENCH,
      bins: [{ label: 'Tray', ...size, height: 3, category: 'Tools' }],
    });
    if (!built.ok || !built.value) throw new Error('the tray does not build');
    const { layout } = built.value;
    const [{ id }] = (layout as unknown as { bins: readonly { id: string }[] }).bins;
    const designs = createdDesigns('Tray', { ...size, height: 3, ...design });
    const ops = [{ op: 'updateBin', bin: { id }, set: { design: 'new-design' } }];
    const prepared = code.prepareChanges(
      openedLayout(layout, false),
      { summary: 'Link the tray', ops },
      designs
    );
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    return { code, layout, designs, after: prepared.result.layout };
  }

  it('takes the custom shape of the design', async () => {
    const cells = Array.from({ length: 16 }, (_, i) => (i % 4 < 2 || i < 8 ? 1 : 0));
    const cellMask = { cols: 4, rows: 4, cells };
    const { after } = await linked({ width: 2, depth: 2 }, { cellMask });
    expect(after).toMatchObject({ bins: [{ linkedDesignId: 'new-design', cellMask }] });
  });

  it('is a problem on the print bed when the design prints in one piece', async () => {
    const { code, layout, designs, after } = await linked(
      { width: 8, depth: 1 },
      { splitToFitBed: false }
    );
    const overBed = expect.objectContaining({ code: 'binsOverBed', names: ['Tray'] });
    expect(code.checkLayout(after, designs)).toEqual([overBed]);
    expect(code.checkLayoutChange(after, layout, designs)).toEqual([
      expect.objectContaining({ code: 'binsOverBed', added: true }),
    ]);
    expect(code.checkLayout(after)).toEqual([expect.objectContaining({ code: 'binsSplitForBed' })]);
  });
});

describe('the bin with a selected compartment', () => {
  it('is selected in DS11 under the name and the id that the app has for it', async () => {
    const code = await appCode();
    const { designScreenOf } = await import('@/shell/AskAi/adapters/designScreen');
    const { useDesignerStore } = await import('@/features/bin-designer/store');
    const { params, ui, ...rest } = useDesignerStore.getState();
    const settings = SIX_ROOM_BIN.settings as Partial<typeof params>;
    const live = designScreenOf(
      {
        ...rest,
        params: { ...params, ...settings },
        ui: { ...ui, selectedPartKey: 'compartment:0' },
      },
      0.4
    );
    const read = code.readDesign(SIX_ROOM_BIN, null);
    expect(read.screen?.selected).toEqual(live.selected);
    const question = GOLDEN.find(({ id }) => id === 'DS11')?.turns[0];
    expect(question?.startsWith(`${live.selected?.name}: `)).toBe(true);
  });

  it('gets 60 mm in the first column, as the design tool sizes it', async () => {
    const code = await appCode();
    const prepared = code.prepareDesign(SIX_ROOM_BIN, {
      summary: 'Make the front left compartment 60 mm wide',
      target: 'open',
      set: [],
      compartmentSizes: { columns: [60, null, null], rows: [null, null] },
    });
    expect(prepared.kind).toBe('preview');
  });
});

describe('the pocket fixtures', () => {
  it('reads the pockets of the open design as the panel does', async () => {
    const code = await appCode();
    expect(code.readCutouts(BOWL_BIN).cutouts?.pockets).toEqual([
      expect.objectContaining({ id: 'bowl', shape: 'circle', label: 'Bowl', uncut: null }),
    ]);
    expect(code.readCutouts(SPOON_BIN).cutouts?.pockets).toEqual([
      expect.objectContaining({ id: 'spoon', label: 'Spoon', uncut: null, splitDepth: null }),
    ]);
  });

  it('sets the scoop of the Bowl pocket with the app pocket code', async () => {
    const code = await appCode();
    const changed = code.changePockets(code.designParams(BOWL_BIN), [
      { path: 'bowl.scoop', value: 16 },
    ]);
    if (!changed.ok) throw new Error(changed.error.reason);
    expect(changed.value).toMatchObject({ added: 0, changed: 1, removed: 0 });
    const after = code.readCutouts({ ...BOWL_BIN, settings: changed.value.params });
    expect(after.cutouts?.pockets[0]?.scoop).toBe(16);
  });

  it('splits the Spoon pocket into two depths with the app pocket code', async () => {
    const code = await appCode();
    const changed = code.changePockets(code.designParams(SPOON_BIN), [
      { path: 'spoon.split', value: { a: [50, -1], b: [50, 30], cutDepth: 25 } },
    ]);
    if (!changed.ok) throw new Error(changed.error.reason);
    const after = code.readCutouts({ ...SPOON_BIN, settings: changed.value.params });
    expect(after.cutouts?.pockets[0]?.splitDepth).not.toBeNull();
  });

  it('adds a raised shape to a hollow bin, and names the lock of a solid one', async () => {
    const code = await appCode();
    const hollow = code.designParams({
      ...BOWL_BIN,
      settings: { style: 'standard', base: { solid: false } },
    });
    const added = code.changeRaised(hollow, [
      { path: 'new.1', value: { shape: 'circle', x: 10, y: 10, width: 8, depth: 8 } },
    ]);
    if (!added.ok) throw new Error(added.error.reason);
    expect(added.value).toMatchObject({ added: 1, changed: 0, removed: 0 });
    const solid = code.changeRaised(code.designParams(BOWL_BIN), [
      { path: 'new.1', value: { shape: 'circle', x: 10, y: 10, width: 8, depth: 8 } },
    ]);
    expect(solid.ok).toBe(false);
    if (!solid.ok) expect(solid.error.reason).toContain('This bin stands no raised shapes');
  });

  it('gives a second raised shape an id of its own, as the app does', async () => {
    const code = await appCode();
    const hollow = code.designParams({
      ...BOWL_BIN,
      settings: { style: 'standard', base: { solid: false } },
    });
    const peg = { shape: 'circle', x: 10, y: 10, width: 8, depth: 8 };
    const first = code.changeRaised(hollow, [{ path: 'new.1', value: peg }]);
    if (!first.ok) throw new Error(first.error.reason);
    const second = code.changeRaised(first.value.params, [
      { path: 'new.1', value: { ...peg, x: 30 } },
    ]);
    if (!second.ok) throw new Error(second.error.reason);
    expect(second.value).toMatchObject({ added: 1, changed: 0 });
  });

  it('refuses a change that the cutout editor refuses', async () => {
    const code = await appCode();
    const changed = code.changePockets(code.designParams(BOWL_BIN), [
      { path: 'bowl.width', value: 500 },
    ]);
    expect(changed.ok).toBe(false);
  });
});
