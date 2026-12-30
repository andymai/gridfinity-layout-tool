import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { prepareChanges } from '@/agent/reader/changes';
import { createTestLayout } from '@/test/testUtils';
import { prepareBaseplateChanges } from './baseplateChanges';
import { movedSettings, prepareDesignChanges } from '@/agent/changes/designChanges';
import type { DesignRules } from '@/agent/changes/designChanges';

const DEFAULTS = {
  width: 1,
  depth: 1,
  height: 3,
  style: 'standard',
  base: { solid: false },
  label: { enabled: false, width: 100 },
  lid: { enabled: false, cutouts: [] as unknown[] },
  cutoutConfig: { topOffset: 0 },
  compartments: { cols: 1, rows: 1, cells: [0] },
  cutouts: [{ id: 'k', depth: 21 }],
};

// A designer that fills missing settings, caps the height at 20, refuses a
// width over 8, turns a solid base into the solid style, and holds a cutout
// fill 7 mm under the rim, as the designer's own write does.
const rules: DesignRules = {
  migrate: (params) => ({
    ...DEFAULTS,
    ...params,
    label: { ...DEFAULTS.label, ...(params.label as object | undefined) },
    height: Math.min(Number(params.height ?? DEFAULTS.height), 20),
    style: (params.base as { solid?: boolean } | undefined)?.solid ? 'solid' : params.style,
  }),
  check: (params) =>
    Number(params.width) > 8 ? { path: 'width', reason: 'Width goes up to 8 units.' } : null,
  defaults: () => DEFAULTS,
  limits: (params) =>
    Number(params.width) > 100 ? { path: 'width', reason: 'Width goes up to 100.' } : null,
  shape: (path) =>
    path === 'label'
      ? { kind: 'object', keys: ['enabled', 'width'], nullable: [], orValue: false }
      : null,
  kindProblem: (path, value) => {
    if (path === 'width') return typeof value === 'number' ? null : 'width takes a number.';
    if (!['label', 'label.enabled'].includes(path)) return null;
    const enabled = path === 'label' ? (value as { enabled?: unknown } | null)?.enabled : value;
    return enabled === undefined || enabled === null || typeof enabled === 'boolean'
      ? null
      : 'label.enabled takes true or false.';
  },
  suggest: () => ({ nearest: [], keys: [] }),
  // Holds a cutout fill under the rim, derives the cutout depths from the
  // height, and keeps the label off a bin under 3 units.
  write: (params, patch) => {
    const next = { ...params, ...patch };
    const tall = Number(next.height) >= 3 ? next : { ...next, label: { enabled: false } };
    return tall.height === params.height
      ? tall
      : {
          ...tall,
          cutoutConfig: { topOffset: Number(tall.height) * 7 - 7 },
          cutouts: [{ id: 'k', depth: Number(tall.height) * 7 }],
        };
  },
};

const open = {
  ...DEFAULTS,
  width: 2,
  height: 6,
  lid: { enabled: true, cutouts: [{ id: 'c1' }] },
  cutoutConfig: { topOffset: 35 },
};
const run = (set: { path: string; value: unknown }[], target: 'open' | 'new' = 'open') =>
  prepareDesignChanges(
    open,
    { summary: 'Change it', target, ...(target === 'new' ? { name: 'Tray' } : {}), set },
    rules
  );

describe('prepareDesignChanges', () => {
  it('sets each path on the open design, and lists what moves', () => {
    const prepared = run([{ path: 'label.enabled', value: true }]);
    expect(prepared).toMatchObject({
      kind: 'preview',
      target: 'open',
      params: { label: { enabled: true, width: 100 } },
      patch: { label: { enabled: true, width: 100 } },
      changes: [{ path: 'label.enabled', from: false, to: true }],
    });
  });

  it('shows the design as the designer writes it, with the settings that the write moves too', () => {
    const prepared = run([{ path: 'height', value: 9 }]);
    expect(prepared).toMatchObject({
      kind: 'preview',
      params: { height: 9, cutoutConfig: { topOffset: 56 } },
      changes: [
        { path: 'height', from: 6, to: 9 },
        { path: 'cutoutConfig.topOffset', from: 35, to: 56 },
      ],
    });
  });

  it('writes every setting that the migration moves, not only the paths asked for', () => {
    const prepared = run([{ path: 'base.solid', value: true }]);
    expect(prepared).toMatchObject({
      kind: 'preview',
      patch: { base: { solid: true }, style: 'solid' },
      changes: [
        { path: 'base.solid', from: false, to: true },
        { path: 'style', from: 'standard', to: 'solid' },
      ],
    });
  });

  it('refuses the cutouts, which their own editor owns, and keys that a design does not have', () => {
    expect(run([{ path: 'cutouts', value: [] }])).toMatchObject({
      kind: 'refused',
      data: { path: 'cutouts' },
    });
    expect(run([{ path: 'drawer', value: 1 }])).toMatchObject({
      kind: 'refused',
      data: { reason: 'drawer is not a bin design setting.' },
    });
  });

  it('refuses a key that its object does not hold, at its path or inside a value', () => {
    expect(run([{ path: 'label.color', value: 'red' }])).toMatchObject({
      kind: 'refused',
      data: { path: 'label.color', reason: 'label.color is not a bin design setting.' },
    });
    expect(
      run([{ path: 'label', value: { enabled: true, width: 100, color: 'red' } }])
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'label', reason: 'label.color is not a bin design setting.' },
    });
    expect(run([{ path: 'cutoutConfig.anything', value: 1 }]).kind).not.toBe('refused');
  });

  it('names the settings that the rules suggest for an unknown one, within the length of a reason', () => {
    const reason = (suggest: DesignRules['suggest'], path = 'label.colour') => {
      const refused = prepareDesignChanges(
        open,
        { summary: 'S', target: 'open', set: [{ path, value: 1 }] },
        { ...rules, suggest }
      );
      if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') return refused.kind;
      return refused.data.reason;
    };
    expect(reason(() => ({ nearest: ['label.width', 'width'], keys: [] }))).toBe(
      'label.colour is not a bin design setting. Nearest: label.width, width.'
    );
    expect(reason(() => ({ nearest: [], keys: ['enabled', 'width'] }))).toBe(
      'label.colour is not a bin design setting. label takes enabled, width.'
    );
    expect(reason(() => ({ nearest: [], keys: [] }), 'drawer')).toBe(
      'drawer is not a bin design setting.'
    );
    const long = reason(() => ({ nearest: ['width'], keys: new Array<string>(500).fill('key') }));
    expect(long).toMatch(/ Nearest: width\. label takes key(, key)+, …$/);
    expect(long.length).toBeLessThanOrEqual(400);

    const deep = `label.${'a'.repeat(100)}`;
    const wide = ['b', 'c'].map((letter) => letter.repeat(120));
    const none = reason(() => ({ nearest: wide, keys: ['enabled', 'width'] }), deep);
    expect(none).toBe(`${deep} is not a bin design setting. Nearest: ${wide.join(', ')}.`);
  });

  it("refuses the lid's cutouts, set at their path or through the whole lid", () => {
    expect(run([{ path: 'lid.cutouts.0.id', value: 'c2' }])).toMatchObject({
      kind: 'refused',
      data: { path: 'lid.cutouts.0.id' },
    });
    expect(run([{ path: 'lid', value: { enabled: true } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'lid.cutouts' },
    });
    expect(
      run([{ path: 'lid', value: { enabled: false, cutouts: [{ id: 'c1' }] } }])
    ).toMatchObject({ kind: 'preview' });
  });

  it('refuses a value of another kind than the setting holds', () => {
    expect(run([{ path: 'label.enabled', value: 'false' }])).toMatchObject({
      kind: 'refused',
      data: { path: 'label.enabled', reason: 'label.enabled takes true or false.' },
    });
    expect(run([{ path: 'label', value: { enabled: 1 } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'label', reason: 'label.enabled takes true or false.' },
    });
  });

  it('refuses a value that the designer would change or refuse', () => {
    expect(run([{ path: 'height', value: 30 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'height' },
    });
    expect(run([{ path: 'width', value: 12 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'width', reason: 'Width goes up to 8 units.' },
    });
  });

  it('makes a new design from the defaults, with its name', () => {
    expect(run([{ path: 'width', value: 3 }], 'new')).toMatchObject({
      kind: 'preview',
      target: 'new',
      name: 'Tray',
      params: { width: 3, depth: 1, height: 3 },
    });
    expect(
      prepareDesignChanges(
        open,
        { summary: 'New', target: 'new', set: [{ path: 'width', value: 3 }] },
        rules
      )
    ).toMatchObject({ kind: 'refused', data: { reason: 'A new design needs a name.' } });
  });

  it('copies the open design, with its pockets, and not the defaults', () => {
    const copy = (set: { path: string; value: unknown }[], name?: string) =>
      prepareDesignChanges(
        open,
        { summary: 'Copy', target: 'copy', ...(name === undefined ? {} : { name }), set },
        rules
      );
    expect(copy([{ path: 'width', value: 6 }], 'Wide')).toMatchObject({
      kind: 'preview',
      target: 'copy',
      name: 'Wide',
      params: { ...open, width: 6 },
      changes: [{ path: 'width', from: 2, to: 6 }],
    });
    expect(copy([], 'Same')).toMatchObject({ kind: 'preview', params: open, changes: [] });
    expect(copy([{ path: 'cutouts', value: [] }], 'No pockets')).toMatchObject({
      kind: 'refused',
      data: { path: 'cutouts' },
    });
    expect(copy([{ path: 'width', value: 6 }])).toMatchObject({ kind: 'refused' });
    expect(
      prepareDesignChanges(
        null,
        { summary: 'Copy', target: 'copy', name: 'Wide', set: [{ path: 'width', value: 6 }] },
        rules
      )
    ).toMatchObject({ kind: 'refused' });
  });

  it('needs a change in set to change a design or make a new one', () => {
    const noChange = { kind: 'refused', data: { reason: expect.stringMatching(/^set: /) } };
    expect(run([])).toMatchObject(noChange);
    expect(run([], 'new')).toMatchObject(noChange);
  });

  it('needs an open design to change one', () => {
    expect(
      prepareDesignChanges(
        null,
        { summary: 'Taller', target: 'open', set: [{ path: 'height', value: 9 }] },
        rules
      )
    ).toMatchObject({ kind: 'refused' });
  });

  it('refuses a path that goes inside a plain value', () => {
    expect(run([{ path: 'label.enabled.value', value: false }])).toMatchObject({
      kind: 'refused',
      data: { path: 'label.enabled.value', reason: expect.stringContaining('label.enabled') },
    });
  });

  it('refuses null inside a value, where it would be stored, not removed', () => {
    expect(run([{ path: 'label', value: { enabled: null, width: 100 } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'label' },
    });
  });

  it('refuses null that the designer would fill in again, and names a plain value to propose', () => {
    expect(run([{ path: 'label.width', value: null }])).toMatchObject({
      kind: 'refused',
      data: { path: 'label.width', reason: expect.stringContaining('propose 100') },
    });
    expect(run([{ path: 'height', value: null }])).toMatchObject({
      kind: 'refused',
      data: { path: 'height' },
    });
    expect(run([{ path: 'label', value: null }])).toMatchObject({
      kind: 'refused',
      data: { path: 'label', reason: expect.stringContaining('Set the fields') },
    });
  });

  it('takes null on an optional setting, which removes it, and on a nullable key', () => {
    const texts = { ...open, surfaceText: { walls: { front: 'A' } } };
    const removed = prepareDesignChanges(
      texts,
      { summary: 'S', target: 'open', set: [{ path: 'surfaceText', value: null }] },
      rules
    );
    expect(removed).toMatchObject({ kind: 'preview' });
    if (removed.kind === 'preview') expect(removed.params.surfaceText).toBeUndefined();
    const walls: DesignRules = {
      ...rules,
      shape: (path) =>
        path === 'walls'
          ? { kind: 'object', keys: ['widthMm'], nullable: ['widthMm'], orValue: false }
          : null,
      migrate: (params) => ({
        ...rules.migrate(params),
        walls: { widthMm: 20, ...(params.walls as object) },
      }),
    };
    expect(
      prepareDesignChanges(
        { ...open, walls: { widthMm: 20 } },
        { summary: 'S', target: 'open', set: [{ path: 'walls.widthMm', value: null }] },
        walls
      )
    ).toMatchObject({ kind: 'preview' });
  });

  it('refuses the settings that the designer panel builds, and the whole compartments', () => {
    for (const path of ['cellMask', 'inserts', 'compartments.cells', 'compartments']) {
      expect(run([{ path, value: [] }])).toMatchObject({ kind: 'refused', data: { path } });
    }
  });

  it('makes compartments after the settings, with their lists kept out of the write', () => {
    const merges = [{ firstColumn: 1, lastColumn: 2, firstRow: 1, lastRow: 1 }];
    const requests: unknown[] = [];
    const written: unknown[] = [];
    const grids: DesignRules = {
      ...rules,
      write: (params, patch) => {
        written.push(patch.compartments);
        return { ...params, ...patch };
      },
      compartments: (_before, params, request) => {
        requests.push([(params.compartments as { cols: number }).cols, request]);
        return { ok: true, params, changes: [], covered: new Set() };
      },
    };
    const texts = { path: 'compartments.compartmentTexts', value: ['A'] };
    const input = {
      summary: 'Merge',
      target: 'open',
      set: [texts, { path: 'compartments.cols', value: 2 }],
      compartmentMerges: merges,
    };
    expect(prepareDesignChanges(open, input, grids)).toMatchObject({ kind: 'preview' });
    expect(requests).toEqual([[2, { merges, lists: new Map([[texts.path, ['A']]]) }]]);
    expect(written).toEqual([{ cols: 2, rows: 1, cells: [0] }]);
    // A target with no compartment grid refuses them.
    expect(prepareDesignChanges(open, { ...input, set: [] }, rules)).toMatchObject({
      kind: 'refused',
      data: { path: 'compartmentMerges' },
    });
  });

  it('lets the write derive the cutout depths, and lists no cutout change', () => {
    const prepared = run([{ path: 'height', value: 9 }]);
    expect(prepared).toMatchObject({ kind: 'preview', params: { cutouts: [{ depth: 63 }] } });
    if (prepared.kind !== 'preview') throw new Error('refused');
    expect(prepared.changes.map((change) => change.path)).not.toContain('cutouts');
  });

  it('refuses a change that the write would undo', () => {
    expect(
      run([
        { path: 'height', value: 2 },
        { path: 'label.enabled', value: true },
      ])
    ).toMatchObject({ kind: 'refused', data: { path: 'label.enabled' } });
  });

  it('names a later call only when a later call keeps the value', () => {
    // The fake holds the fill under the rim across a new height, so the fill holds once the height is in.
    const fill = { path: 'cutoutConfig.topOffset', value: 10 };
    const later = run([{ path: 'height', value: 4 }, fill]);
    expect(later).toMatchObject({
      kind: 'refused',
      data: {
        path: fill.path,
        reason: expect.stringContaining('Make this change in a later call'),
      },
    });
    const first = run([{ path: 'height', value: 4 }]);
    if (first.kind !== 'preview') throw new Error(JSON.stringify(first));
    expect(
      prepareDesignChanges(first.params, { summary: 'Fill', target: 'open', set: [fill] }, rules)
    ).toMatchObject({ kind: 'preview' });

    // A bin under 3 units keeps its label off in any call, so no later call is named.
    const label = { path: 'label.enabled', value: true };
    const never = run([{ path: 'height', value: 2 }, label]);
    if (never.kind !== 'refused' || never.data.outcome !== 'refused') throw new Error('applied');
    expect(never.data).toMatchObject({
      path: label.path,
      reason: expect.stringContaining('Leave it out'),
    });
    expect(never.data.reason).not.toContain('Make this change in a later call');
    const short = run([{ path: 'height', value: 2 }]);
    if (short.kind !== 'preview') throw new Error(JSON.stringify(short));
    const again = prepareDesignChanges(
      short.params,
      { summary: 'Label', target: 'open', set: [label] },
      rules
    );
    expect(again).toMatchObject({ kind: 'refused', data: { path: label.path } });
    if (again.kind === 'refused' && again.data.outcome === 'refused') {
      expect(again.data.reason).not.toContain('Make this change in a later call');
    }
  });

  it('passes on the reason when a later call is refused for another setting', () => {
    const prepared = run([
      { path: 'width', value: 9 },
      { path: 'height', value: 4 },
      { path: 'cutoutConfig.topOffset', value: 10 },
    ]);
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: {
        path: 'cutoutConfig.topOffset',
        reason:
          'The designer would write 21 here with the other changes. A later call with only this change is refused too: Width goes up to 8 units.',
      },
    });
  });

  it('checks the limits before the write, so an untrusted number never reaches it', () => {
    let wrote = false;
    const watched: DesignRules = {
      ...rules,
      write: (params, patch) => {
        wrote = true;
        return rules.write(params, patch);
      },
    };
    const prepared = prepareDesignChanges(
      open,
      { summary: 'Wide', target: 'open', set: [{ path: 'width', value: 100_000_000 }] },
      watched
    );
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'width' } });
    expect(wrote).toBe(false);
  });

  it('refuses a change whose write or check throws, instead of letting the throw out', () => {
    const throwing = (part: 'write' | 'check'): DesignRules => ({
      ...rules,
      [part]: () => {
        throw new RangeError('Invalid array length');
      },
    });
    for (const part of ['write', 'check'] as const) {
      expect(
        prepareDesignChanges(
          open,
          { summary: 'Taller', target: 'open', set: [{ path: 'height', value: 9 }] },
          throwing(part)
        )
      ).toMatchObject({ kind: 'refused', data: { path: null } });
    }
  });

  it('refuses base.lowProfile with two calls that set it, and each of them prepares', () => {
    const prepared = prepareDesignChanges(
      open,
      { summary: 'Change it', target: 'open', set: [{ path: 'base.lowProfile', value: true }] },
      { ...rules, layoutTools: true }
    );
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'base.lowProfile' } });
    const reason =
      prepared.kind === 'refused' && prepared.data.outcome === 'refused'
        ? prepared.data.reason
        : '';
    for (const part of [
      'setLowProfileBase',
      'propose_changes',
      'lowProfileBase',
      'propose_baseplate_changes',
    ]) {
      expect(reason).toContain(part);
    }

    const layout = createTestLayout();
    expect(
      prepareChanges(
        { id: 'desk', layout },
        { summary: 'Low profile', ops: [{ op: 'setLowProfileBase', enabled: true }] }
      )
    ).toMatchObject({ kind: 'preview', result: { layout: { lowProfileBase: true } } });
    expect(
      prepareBaseplateChanges(
        DEFAULT_BASEPLATE_PARAMS,
        { summary: 'Low profile', set: [{ path: 'lowProfileBase', value: true }] },
        undefined,
        undefined,
        {
          lowProfileBase: layout.lowProfileBase,
          snapClipFits: (params) =>
            params.connectorNubs !== true || params.connectorStyle !== 'snapClip',
        }
      )
    ).toMatchObject({ kind: 'preview', lowProfileBase: true });
  });
});

describe('movedSettings', () => {
  it('gives short plain values, and only the setting for any other value', () => {
    const short = 'x'.repeat(40);
    expect(
      movedSettings([
        { path: 'a', from: 1.5, to: null },
        { path: 'b', from: true, to: short },
        { path: 'c', from: 'ok', to: `${short}x` },
        { path: 'd', from: [1], to: 2 },
        { path: 'e', from: undefined, to: 2 },
      ])
    ).toEqual({
      alsoChanged: [
        { path: 'a', from: 1.5, to: null },
        { path: 'b', from: true, to: short },
        { path: 'c' },
        { path: 'd' },
        { path: 'e' },
      ],
    });
  });

  it('lists at most 12 and counts the rest, and gives nothing for no setting', () => {
    const moved = (length: number) =>
      movedSettings(Array.from({ length }, (_, i) => ({ path: `s${i}`, from: 0, to: 1 })));
    expect(moved(12)).not.toHaveProperty('moreChanged');
    expect(moved(15)).toMatchObject({ alsoChanged: { length: 12 }, moreChanged: 3 });
    expect(moved(0)).toEqual({});
  });
});

describe('more designs in one call', () => {
  const many = (target: 'new' | 'copy', more: unknown) =>
    prepareDesignChanges(
      open,
      { summary: 'Trays', target, name: 'Tray 1', set: [{ path: 'width', value: 3 }], more },
      rules
    );

  it('prepares each design on its own base, in order, with its name', () => {
    const prepared = many('new', [
      { name: 'Tray 2', set: [{ path: 'width', value: 4 }] },
      { name: 'Tray 3', set: [{ path: 'height', value: 9 }] },
    ]);
    expect(prepared).toMatchObject({
      kind: 'preview',
      name: 'Tray 1',
      params: { width: 3 },
      more: [
        { name: 'Tray 2', params: { width: 4, height: 3 }, changes: [{ path: 'width', to: 4 }] },
        { name: 'Tray 3', params: { width: 1, height: 9 } },
      ],
    });
    const copies = many('copy', [{ name: 'Copy 2', set: [] }]);
    expect(copies).toMatchObject({ kind: 'preview', more: [{ name: 'Copy 2', params: open }] });
  });

  it('refuses the card when one design is refused, naming its place', () => {
    const prepared = many('new', [
      { name: 'Tray 2', set: [{ path: 'width', value: 4 }] },
      {
        name: 'Tray 3',
        set: [
          { path: 'depth', value: 2 },
          { path: 'width', value: 12 },
        ],
      },
    ]);
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'more.1.set.1' } });
    expect(JSON.stringify(prepared)).toContain('Width goes up to 8 units.');
    expect(many('new', [{ name: 'Tray 2', set: [{ path: 'width', value: '4' }] }])).toMatchObject({
      kind: 'refused',
      data: { path: 'more.0.set.0' },
    });
  });

  it('refuses more designs with target open, and more than the most designs in one call', () => {
    expect(
      prepareDesignChanges(
        open,
        {
          summary: 'Wide',
          target: 'open',
          set: [{ path: 'width', value: 3 }],
          more: [{ name: 'Tray 2', set: [{ path: 'width', value: 4 }] }],
        },
        rules
      )
    ).toMatchObject({ kind: 'refused', data: { reason: expect.stringContaining('more') } });
    const eight = Array.from({ length: 8 }, (_, i) => ({
      name: `Tray ${i + 2}`,
      set: [{ path: 'width', value: 2 }],
    }));
    expect(many('new', eight)).toMatchObject({ kind: 'refused' });
    expect(many('new', eight.slice(1))).toMatchObject({ kind: 'preview' });
  });
});
