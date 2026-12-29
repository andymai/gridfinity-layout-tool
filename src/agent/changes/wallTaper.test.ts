import { describe, expect, it } from 'vitest';
import { prepareBinDesign } from '@/features/bin-designer/domain';
import type { OverhangConfig } from '@/core/types';
import { resolveOverhang } from '@/shared/utils/overhang';

type Settings = Record<string, unknown>;
type Change = { readonly path: string; readonly value: unknown };

const at = (field: string, value: unknown): Change => ({ path: `overhang.taper.${field}`, value });
const whole = (value: object): Change => ({ path: 'overhang.taper', value });
const flat = { left: 0, right: 0, front: 0, back: 0 };
const rim = { path: 'overhang.left', value: 6 };

const run = (set: readonly Change[], open: Settings | null = null) =>
  prepareBinDesign(open, {
    summary: 'Taper',
    target: open === null ? 'new' : 'open',
    name: 'Taper',
    set,
  });

function refusal(set: readonly Change[], open: Settings | null = null) {
  const prepared = run(set, open);
  if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') {
    throw new Error(`not refused: ${JSON.stringify(prepared)}`);
  }
  return prepared.data;
}

function made(set: readonly Change[], open: Settings | null = null): Settings {
  const prepared = run(set, open);
  if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
  return prepared.params;
}

const overhangOf = (params: Settings) => params.overhang as OverhangConfig;
const taperOf = (params: Settings) => resolveOverhang(overhangOf(params)).taper;

const BAND = 'overhang.taper.bandHeight';
const SIDES = 'overhang.taper.left, right, front or back';
const DRAFT = 'overhang.taper.profile = "draft"';

const chamfer = [
  rim,
  whole({ enabled: true, profile: 'chamfer', bandHeight: 10, ...flat, left: 6 }),
];
const draft = [whole({ profile: 'draft', angleDeg: { ...flat, right: 3 } })];

describe('a request with a part of a wall taper', () => {
  const parts: [string, unknown, string[], string[]][] = [
    ['enabled', true, [BAND, SIDES], [DRAFT]],
    ['profile', 'chamfer', [BAND, SIDES], [DRAFT]],
    ['profile', 'fillet', [BAND, SIDES], [DRAFT]],
    ['profile', 'draft', ['overhang.taper.angleDeg'], [BAND, SIDES, DRAFT]],
    ['bandHeight', 10, [SIDES], [BAND, DRAFT]],
    ...['left', 'right', 'front', 'back'].flatMap((side): typeof parts => [
      [side, 6, [BAND], [SIDES, DRAFT]],
      [`angleDeg.${side}`, 3, [DRAFT], [BAND, SIDES]],
    ]),
    ['angleDeg', { ...flat, left: 3 }, [DRAFT], [BAND, SIDES, 'angleDeg.right']],
  ];

  it.each(parts)('refuses %s = %j alone and names what is missing', (field, value, has, lacks) => {
    const nested = field.startsWith('angleDeg.')
      ? { angleDeg: { ...flat, [field.slice(9)]: value } }
      : { [field]: value };
    const forms = [
      at(field, value),
      whole(nested),
      { path: 'overhang', value: { ...flat, taper: nested } },
    ];
    for (const change of forms) {
      const { path, reason } = refusal([change]);
      expect(path).toBe(change.path);
      for (const name of has) expect(reason).toContain(name);
      for (const name of lacks) expect(reason).not.toContain(name);
    }
  });

  it('names the other angles when angleDeg holds one side', () => {
    const one = refusal([at('angleDeg', { left: 3 })]);
    expect(one.reason).toContain(DRAFT);
    expect(one.reason).toContain('overhang.taper.angleDeg.right, front, back');
    const profiled = refusal([whole({ profile: 'draft', angleDeg: { left: 3 } })]);
    expect(profiled.reason).toContain('overhang.taper.angleDeg.right, front, back');
    expect(profiled.reason).not.toContain(DRAFT);
  });

  it('names the switch of a taper that is off in the design', () => {
    const off = made([at('enabled', false)], made(chamfer));
    expect(refusal([at('bandHeight', 12)], off).reason).toContain('overhang.taper.enabled = true');
    const all = made([{ path: 'overhang.enabled', value: false }], made(chamfer));
    expect(refusal([at('bandHeight', 12)], all).reason).toContain('overhang.enabled = true');
    expect(taperOf(made([at('bandHeight', 12), at('enabled', true)], off))).not.toBeNull();
  });

  it('refuses an angle on a chamfer, and a draft in place of a chamfer with no angles', () => {
    const open = made(chamfer);
    expect(refusal([at('angleDeg.left', 3)], open).reason).toContain(DRAFT);
    expect(refusal([at('profile', 'draft')], open).reason).toContain('overhang.taper.angleDeg');
  });

  it('refuses a new angle on a chamfer that the request restates', () => {
    const open = made(chamfer);
    const stored = overhangOf(open).taper;
    for (const set of [
      [at('profile', 'chamfer'), at('angleDeg.left', 3)],
      [at('profile', 'chamfer'), at('angleDeg', { ...flat, left: 3 })],
      [whole({ ...stored, angleDeg: { ...flat, left: 3 } })],
    ]) {
      const { reason } = refusal(set, open);
      expect(reason).toContain(DRAFT);
      expect(reason).toContain('takes no angles');
    }
  });

  it('refuses a zero side with a band height on a wall with no taper', () => {
    const { reason } = refusal([whole({ profile: 'chamfer', bandHeight: 10, ...flat })]);
    expect(reason).toContain(SIDES);
  });

  it('keeps the longest reason whole', () => {
    const open = made([
      { path: 'overhang.enabled', value: false },
      whole({ enabled: false, profile: 'chamfer', bandHeight: 0, ...flat }),
    ]);
    expect(refusal([at('profile', 'fillet')], open).reason).toMatch(/at least as large\.$/);
  });
});

describe('a request with a whole wall taper', () => {
  it('makes a chamfer from a band height and some sides, with the other sides 0', () => {
    const params = made([rim, whole({ profile: 'chamfer', bandHeight: 10, left: 6 })]);
    expect(overhangOf(params).taper).toMatchObject({ ...flat, left: 6 });
    expect(taperOf(params)).toMatchObject({ profile: 'chamfer', bandHeight: 10, ...flat, left: 6 });
    const byPath = made([rim, at('bandHeight', 10), at('left', 6)]);
    expect(taperOf(byPath)).toMatchObject({ profile: 'chamfer', bandHeight: 10, ...flat, left: 6 });
  });

  it('makes a draft from the profile and the angles, with a rim of real numbers', () => {
    const angles = { ...flat, right: 3 };
    for (const set of [
      draft,
      [at('profile', 'draft'), at('angleDeg', angles)],
      [at('profile', 'draft'), at('angleDeg.right', 3)],
    ]) {
      const params = made(set);
      expect(taperOf(params)?.right).toBeGreaterThan(0);
      expect(overhangOf(params)).toMatchObject({ left: 0, front: 0, back: 0 });
      expect(overhangOf(params).taper?.angleDeg).toEqual(angles);
    }
  });

  it('keeps a taper that the request turns off or takes away', () => {
    for (const set of [
      [at('enabled', false)],
      [at('enabled', false), at('profile', 'draft')],
      [whole({ enabled: false, profile: 'chamfer', bandHeight: 10 })],
      [{ path: 'overhang.enabled', value: false }, at('bandHeight', 10)],
      [{ path: 'overhang.taper', value: null }],
    ]) {
      expect(taperOf(made(set))).toBeNull();
      expect(taperOf(made(set, made(chamfer)))).toBeNull();
    }
  });

  it('takes zeros that straighten a wall with a taper', () => {
    expect(taperOf(made([at('left', 0)], made(chamfer)))).toBeNull();
    expect(taperOf(made([at('angleDeg', flat)], made(draft)))).toBeNull();
    const none = { profile: 'chamfer', bandHeight: 0, ...flat };
    const upright = { profile: 'draft', bandHeight: 0, ...flat, angleDeg: flat };
    for (const [taper, open] of [
      [none, chamfer],
      [upright, draft],
    ] as const) {
      const inOverhang = { path: 'overhang', value: { ...flat, left: 6, taper } };
      expect(taperOf(made([whole(taper)], made(open)))).toBeNull();
      expect(taperOf(made([inOverhang], made(open)))).toBeNull();
    }
  });

  it.each([0, 4])('holds a base overhang of %s mm when a draft is replaced', (base) => {
    const open = made([{ path: 'overhang.right', value: base }, ...draft]);
    const angles = { ...flat, right: 5 };
    const byPath = overhangOf(made([at('angleDeg.right', 5)], open));
    expect(byPath.right - (byPath.taper?.right ?? 0)).toBeCloseTo(base, 5);
    for (const taper of [
      { profile: 'draft', angleDeg: angles },
      { enabled: true, profile: 'draft', bandHeight: 0, ...flat, angleDeg: angles },
    ]) {
      expect(overhangOf(made([whole(taper)], open)).right).toBeCloseTo(byPath.right, 5);
      const inOverhang = { path: 'overhang', value: { ...overhangOf(open), taper } };
      expect(overhangOf(made([inOverhang], open)).right).toBeCloseTo(byPath.right, 5);
    }
    const straight = made([whole({ profile: 'draft', angleDeg: flat })], open);
    expect(overhangOf(straight).right).toBeCloseTo(base, 5);
  });

  it.each(['chamfer', 'fillet'])('keeps the overhang of a side that a %s gives up', (profile) => {
    const both = { ...flat, left: 6, right: 6 };
    const on = made([
      rim,
      { path: 'overhang.right', value: 6 },
      whole({ profile, bandHeight: 10, ...both }),
    ]);
    const angles = { ...flat, right: 3 };
    const whole3 = { profile: 'draft', angleDeg: angles };
    for (const open of [on, made([at('enabled', false)], on)]) {
      for (const set of [
        [whole({ enabled: true, ...whole3 })],
        [whole({ enabled: true, ...whole3, bandHeight: 0, ...flat })],
        [whole({ ...overhangOf(open).taper, enabled: true, ...whole3 })],
        [at('enabled', true), at('profile', 'draft'), at('angleDeg', angles)],
        [{ path: 'overhang', value: { ...overhangOf(open), taper: whole3 } }],
      ]) {
        const overhang = overhangOf(made(set, open));
        expect(overhang.left).toBe(6);
        expect(overhang.taper?.left).toBe(0);
        expect(overhang.taper?.right).toBeGreaterThan(0);
      }
    }
    const leaning = overhangOf(made([whole(whole3)], on));
    expect(leaning.right).toBeCloseTo(leaning.taper?.right ?? 0, 5);
  });

  it('holds the whole overhang under a taper that was off', () => {
    const off = made([rim, whole({ enabled: false, profile: 'chamfer', bandHeight: 10, left: 6 })]);
    const on = overhangOf(made([whole({ profile: 'draft', angleDeg: { ...flat, left: 3 } })], off));
    expect(on.left - (on.taper?.left ?? 0)).toBeCloseTo(6, 5);
  });

  it.each([0, 4])('holds a base overhang of %s mm when a draft goes off and on', (base) => {
    const open = made([{ path: 'overhang.right', value: base }, ...draft]);
    const angles = { ...flat, right: 3 };
    const inOverhang = (from: Settings, taper: object | undefined): Change => ({
      path: 'overhang',
      value: { ...overhangOf(from), taper },
    });
    const { taper: drafted } = overhangOf(open);
    for (const off of [
      made([at('enabled', false)], open),
      made([whole({ ...drafted, enabled: false })], open),
      made([inOverhang(open, { ...drafted, enabled: false })], open),
    ]) {
      expect(overhangOf(off).right).toBeCloseTo(base, 5);
      for (const set of [
        [whole({ profile: 'draft', angleDeg: angles })],
        [whole({ ...drafted, enabled: true })],
        [at('enabled', true), at('profile', 'draft'), at('angleDeg', angles)],
        [inOverhang(off, { enabled: true, profile: 'draft', angleDeg: angles })],
      ]) {
        const on = made(set, off);
        expect(overhangOf(on).right).toBeCloseTo(overhangOf(open).right, 5);
        expect(taperOf(on)?.right).toBeGreaterThan(0);
      }
    }
    const gone = made([{ path: 'overhang.taper', value: null }], open);
    expect(overhangOf(gone).right).toBeCloseTo(base, 5);
    expect(overhangOf(made(draft, gone)).right).toBeCloseTo(overhangOf(open).right, 5);
  });

  it('keeps an overhang that the request names as it turns a draft off or on', () => {
    const open = made([{ path: 'overhang.right', value: 4 }, ...draft]);
    const named = { path: 'overhang.right', value: 7 };
    expect(overhangOf(made([named, at('enabled', false)], open)).right).toBe(7);
    const rimmed = { path: 'overhang.right', value: overhangOf(open).right };
    const kept = overhangOf(made([rimmed, at('enabled', false)], open));
    expect(kept.right).toBe(rimmed.value);
    const off = made([at('enabled', false)], open);
    expect(overhangOf(made([named, at('enabled', true)], off)).right).toBe(7);
    expect(overhangOf(made([{ path: 'overhang', value: overhangOf(open) }], off))).toEqual(
      overhangOf(open)
    );
  });

  it('clears a side of a taper that is off', () => {
    for (const off of [
      made([at('enabled', false)], made(chamfer)),
      made([{ path: 'overhang.enabled', value: false }], made(chamfer)),
    ]) {
      const cleared = made([at('left', 0)], off);
      expect(overhangOf(cleared).taper?.left).toBe(0);
      expect(taperOf(cleared)).toBeNull();
    }
  });

  it('takes a chamfer that carries the angles that the design holds', () => {
    const open = made(chamfer.concat(at('angleDeg', flat)));
    const held = made([at('profile', 'chamfer'), at('bandHeight', 10), at('left', 6)], {
      ...open,
      overhang: {
        ...overhangOf(open),
        taper: { ...overhangOf(open).taper, angleDeg: { ...flat, left: 3 } },
      },
    });
    const echo = { ...overhangOf(held).taper, bandHeight: 12 };
    expect(taperOf(made([whole(echo)], held))).toMatchObject({
      profile: 'chamfer',
      bandHeight: 12,
    });
  });

  it('refuses a whole draft with no angles on a chamfer, whose mm sides are 0', () => {
    const { reason } = refusal(
      [whole({ profile: 'draft', bandHeight: 0, ...flat })],
      made(chamfer)
    );
    expect(reason).toContain('overhang.taper.angleDeg');
  });

  it('leaves a taper that the request does not name', () => {
    const off = made([at('enabled', false)], made(chamfer));
    const overhang = { ...overhangOf(off), right: 4 };
    expect(overhangOf(made([{ path: 'overhang', value: overhang }], off))).toEqual(overhang);
    expect(made([{ path: 'width', value: 3 }], off).overhang).toEqual(off.overhang);
  });
});
