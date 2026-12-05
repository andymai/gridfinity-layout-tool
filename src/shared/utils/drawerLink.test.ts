import { describe, expect, it } from 'vitest';
import { isErr } from '@/core/result';
import { mm } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import {
  createTestBin,
  createTestLayout,
  createTestLibrary,
  expectErr,
  expectOk,
} from '@/test/testUtils';
import {
  DRAWER_LINK_PLATE_MAX_CHARS,
  baseplateSetupLink,
  buildDrawerLinkLayout,
  encodePlateSettings,
  isFirstVisitLayout,
  parseDrawerLink,
} from './drawerLink';

function parsed(search: string) {
  const result = parseDrawerLink(search);
  if (result === null) throw new Error(`no drawer link in "${search}"`);
  return result;
}

describe('parseDrawerLink', () => {
  it('returns null when the URL carries no drawer', () => {
    expect(parseDrawerLink('')).toBeNull();
    expect(parseDrawerLink('?share=abc')).toBeNull();
  });

  it('reads width and depth', () => {
    expect(expectOk(parsed('?drawer=297x525'))).toEqual({ widthMm: 297, depthMm: 525 });
  });

  it('reads an optional height and decimals', () => {
    expect(expectOk(parsed('?drawer=414.5x318x76'))).toEqual({
      widthMm: 414.5,
      depthMm: 318,
      heightMm: 76,
    });
  });

  it('accepts a multiplication sign and an upper-case X', () => {
    expect(expectOk(parsed(`?drawer=${encodeURIComponent('297×525')}`)).widthMm).toBe(297);
    expect(expectOk(parsed('?drawer=297X525')).depthMm).toBe(525);
  });

  it('carries a cleaned name', () => {
    const spec = expectOk(parsed('?drawer=297x525&name=%20IKEA%20%20Alex%0A'));
    expect(spec.name).toBe('IKEA Alex');
  });

  it('drops a blank name and caps a long one', () => {
    expect(expectOk(parsed('?drawer=297x525&name=%20%20')).name).toBeUndefined();
    expect(expectOk(parsed(`?drawer=297x525&name=${'a'.repeat(200)}`)).name).toHaveLength(64);
  });

  it.each(['297', '297x', 'x525', '297x525x', '-297x525', '297x525x60x2', 'abc', '297,525'])(
    'rejects the malformed size %s',
    (size) => {
      expect(isErr(parsed(`?drawer=${size}`))).toBe(true);
    }
  );

  it('rejects a zero dimension', () => {
    expect(isErr(parsed('?drawer=0x525'))).toBe(true);
    expect(isErr(parsed('?drawer=297x525x0'))).toBe(true);
  });

  it.each(['297x525x0.5', '297x525x6000', '6000x525', '297x0.9'])(
    'rejects %s, outside the 1 to 5000 mm a synced layout may hold',
    (size) => {
      expect(isErr(parsed(`?drawer=${size}`))).toBe(true);
    }
  );

  it('accepts the measurable bounds themselves', () => {
    expect(expectOk(parsed('?drawer=297x525x1')).heightMm).toBe(1);
    expect(expectOk(parsed('?drawer=297x525x5000')).heightMm).toBe(5000);
  });
});

describe('a baseplate setup link', () => {
  const origin = 'https://example.test';
  const plate = { magnetHoles: true, connectorStyle: 'dovetail', paddingLeft: 3 };
  const searchOf = (link: string): string => link.slice(link.indexOf('?'));

  it('reads back the drawer, the bed and the settings that it wrote', () => {
    const spec = {
      widthMm: 297.5,
      depthMm: 525,
      heightMm: 60,
      name: 'Desk & tools',
      bedMm: { width: 256, depth: 220 },
      plate,
    };
    const link = baseplateSetupLink(origin, spec) ?? '';
    expect(
      link.startsWith(
        `${origin}/baseplate?drawer=297.5x525x60&name=Desk+%26+tools&bed=256x220&plate=`
      )
    ).toBe(true);
    expect(expectOk(parsed(searchOf(link)))).toEqual(spec);
  });

  it('reads back a grid with no measurement', () => {
    const spec = { widthMm: 273, depthMm: 168, grid: { width: 6.5, depth: 4 } };
    const link = baseplateSetupLink(origin, spec) ?? '';
    expect(link).toBe(`${origin}/baseplate?grid=6.5x4`);
    expect(expectOk(parsed(searchOf(link)))).toEqual(spec);
  });

  it('writes no plate value for no settings', () => {
    expect(baseplateSetupLink(origin, { widthMm: 300, depthMm: 400, plate: {} })).toBe(
      `${origin}/baseplate?drawer=300x400`
    );
  });

  it.each([
    ['a grid past the largest drawer', '?grid=51x4'],
    ['a grid off the half step', '?grid=6.25x4'],
    ['a grid with a height', '?grid=6x4x3'],
    ['a bed below the smallest', '?drawer=300x400&bed=41x200'],
    ['a bed past the largest', '?drawer=300x400&bed=256x3001'],
    ['a bed that is no pair', '?drawer=300x400&bed=256'],
    ['settings that are no base64url', '?drawer=300x400&plate=%7B%7D'],
    ['settings that are no JSON', '?drawer=300x400&plate=e21hZ25ldA'],
    ['settings that are no UTF-8', '?drawer=300x400&plate=_w'],
    ['settings that are a list', `?drawer=300x400&plate=${encodePlateSettings([] as never)}`],
    [
      'settings past the length limit',
      `?drawer=300x400&plate=${'A'.repeat(DRAWER_LINK_PLATE_MAX_CHARS + 1)}`,
    ],
  ])('refuses %s', (_name, search) => {
    expectErr(parsed(search));
  });

  it('prefers the drawer when a link has a drawer and a grid', () => {
    const spec = expectOk(parsed('?drawer=300x400&grid=6x4'));
    expect(spec.grid).toBeUndefined();
    expect(spec.widthMm).toBe(300);
  });
});

describe('buildDrawerLinkLayout with a setup', () => {
  const base = createTestLayout();

  it('sets the print bed, and keeps a square bed as one size', () => {
    const wide = expectOk(
      buildDrawerLinkLayout(
        base,
        { widthMm: 297, depthMm: 525, bedMm: { width: 256, depth: 220 } },
        'X'
      )
    );
    expect(wide.printBedSize).toBe(256);
    expect(wide.printBedDepth).toBe(220);
    const square = expectOk(
      buildDrawerLinkLayout(
        { ...base, printBedDepth: mm(180) },
        { widthMm: 297, depthMm: 525, bedMm: { width: 300, depth: 300 } },
        'X'
      )
    );
    expect(square.printBedSize).toBe(300);
    expect(square.printBedDepth).toBeUndefined();
  });

  it('puts the settings of the link on top of the fitted padding', () => {
    const layout = expectOk(
      buildDrawerLinkLayout(
        base,
        { widthMm: 297, depthMm: 525, plate: { magnetHoles: true, paddingLeft: 3 } },
        'X'
      )
    );
    expect(layout.baseplateParams).toMatchObject({
      magnetHoles: true,
      paddingLeft: 3,
      paddingRight: 1.5,
      paddingFront: 10.5,
    });
  });

  it.each([
    ['a value past its range', { paddingLeft: 9999 }],
    ['a value of the wrong type', { magnetDiameter: 'big' }],
    [
      'a padding that is no number, with good settings beside it',
      { paddingLeft: 'bad', connectorStyle: 'puzzle' },
    ],
    ['a setting that the app does not know', { evil: '<script>' }],
    ['a switch that the app does not know, set to off', { evil: false }],
    [
      'a key of the object prototype',
      JSON.parse('{"__proto__":{"x":1}}') as Record<string, unknown>,
    ],
    [
      'a group with a part that the app does not know',
      { cornerRadii: { tl: 1, tr: 1, bl: 1, br: 1, x: 1 } },
    ],
  ])('refuses settings with %s', (_name, plate) => {
    expectErr(buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525, plate }, 'X'));
  });

  it.each(['magnetCrushRibs', 'magnetChamfer', 'magnetPopOutHoles', 'detachMargins'])(
    'takes %s set to off, which the app stores as no key',
    (key) => {
      const layout = expectOk(
        buildDrawerLinkLayout(
          base,
          { widthMm: 297, depthMm: 525, plate: { [key]: false, magnetHoles: true } },
          'X'
        )
      );
      expect(layout.baseplateParams).not.toHaveProperty(key);
      expect(layout.baseplateParams?.magnetHoles).toBe(true);
    }
  );

  it('keeps the settings of a whole group as the link gives them', () => {
    const plate = {
      cornerRadii: { tl: 1, tr: 2, bl: 3, br: 4 },
      screwHoles: { enabled: true, diameter: 4, headStyle: 'countersink' },
    };
    const layout = expectOk(
      buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525, plate }, 'X')
    );
    expect(layout.baseplateParams).toMatchObject(plate);
  });

  it('puts the side of a half unit on the drawer, where the generator reads it', () => {
    const layout = expectOk(
      buildDrawerLinkLayout(
        base,
        {
          widthMm: 273,
          depthMm: 168,
          grid: { width: 6.5, depth: 4 },
          plate: { fractionalEdgeX: 'start' },
        },
        'X'
      )
    );
    expect(layout.drawer.fractionalEdgeX).toBe('start');
    expect(layout.drawer.fractionalEdgeY).toBeUndefined();
  });

  it('fits a setup at 42 mm on a layout with another pitch, and a plain drawer at that pitch', () => {
    const own = { ...base, gridUnitMm: mm(40), gridUnitMmY: mm(45) };
    const drawerOnly = { widthMm: 297, depthMm: 525 };
    const plain = expectOk(buildDrawerLinkLayout(own, drawerOnly, 'X'));
    expect([plain.gridUnitMm, plain.gridUnitMmY, plain.drawer.width]).toEqual([40, 45, 7]);
    for (const extra of [{ bedMm: { width: 256, depth: 256 } }, { plate: { magnetHoles: true } }]) {
      const setup = expectOk(buildDrawerLinkLayout(own, { ...drawerOnly, ...extra }, 'X'));
      expect([setup.gridUnitMm, setup.gridUnitMmY, setup.drawer.width]).toEqual([42, undefined, 7]);
      expect(setup.baseplateParams?.paddingLeft).toBe(1.5);
    }
  });

  it('opens a grid at 42 mm on a layout with another pitch', () => {
    const own = { ...base, gridUnitMm: mm(40), gridUnitMmY: mm(45) };
    const layout = expectOk(
      buildDrawerLinkLayout(
        own,
        { widthMm: 273, depthMm: 168, grid: { width: 6.5, depth: 4 } },
        'X'
      )
    );
    expect(layout.gridUnitMm).toBe(42);
    expect(layout.gridUnitMmY).toBeUndefined();
  });

  it.each([
    ['past the largest drawer', { width: 51, depth: 4 }],
    ['off the half step', { width: 6.25, depth: 4 }],
    ['that is no number', { width: Number.NaN, depth: 4 }],
  ])('refuses a grid %s', (_name, grid) => {
    expectErr(buildDrawerLinkLayout(base, { widthMm: 0, depthMm: 0, grid }, 'X'));
  });

  it('writes no link for settings that are too long for one', () => {
    const plate = { splitOverride: { cols: Array.from({ length: 900 }, () => 1), rows: [1] } };
    expect(encodePlateSettings(plate).length).toBeGreaterThan(DRAWER_LINK_PLATE_MAX_CHARS);
    expect(
      baseplateSetupLink('https://example.test', { widthMm: 300, depthMm: 400, plate })
    ).toBeNull();
  });

  it('opens a grid as it is, with no measurement and no padding', () => {
    const layout = expectOk(
      buildDrawerLinkLayout(
        base,
        { widthMm: 273, depthMm: 168, grid: { width: 6.5, depth: 4 }, name: 'Grid' },
        'X'
      )
    );
    expect(layout.name).toBe('Grid');
    expect(layout.drawer).toMatchObject({ width: 6.5, depth: 4 });
    expect(layout.drawer.measuredMm).toBeUndefined();
    expect(layout.baseplateParams).toMatchObject({ syncWithLayout: true, paddingLeft: 0 });
  });
});

describe('buildDrawerLinkLayout', () => {
  const base = createTestLayout();

  it('fits whole grid units inside the drawer and keeps the measurement', () => {
    const layout = expectOk(buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525 }, 'X'));
    expect(layout.drawer.width).toBe(7);
    expect(layout.drawer.depth).toBe(12);
    expect(layout.drawer.measuredMm).toEqual({ width: 297, depth: 525 });
  });

  it('fits a drawer narrower than one unit when half units are allowed', () => {
    const layout = expectOk(
      buildDrawerLinkLayout(base, { widthMm: 30, depthMm: 84 }, 'X', { allowHalf: true })
    );
    expect(layout.drawer.width).toBe(0.5);
    expect(layout.drawer.depth).toBe(2);
  });

  it('takes a half unit from the slack when allowed, and pads from what is left', () => {
    // 400 − 9×42 = 22 leaves room for half a unit: 9.5 units, 1 mm left, 0.5 a side.
    // 300 − 7×42 = 6 has no room for one, so depth keeps 7 units and 3 mm a side.
    const layout = expectOk(
      buildDrawerLinkLayout(base, { widthMm: 400, depthMm: 300 }, 'X', { allowHalf: true })
    );
    expect(layout.drawer.width).toBe(9.5);
    expect(layout.drawer.depth).toBe(7);
    expect(layout.baseplateParams).toMatchObject({ paddingLeft: 0.5, paddingFront: 3 });
    expect(
      expectOk(buildDrawerLinkLayout(base, { widthMm: 400, depthMm: 300 }, 'X')).drawer.width
    ).toBe(9);
  });

  it('splits the leftover evenly into baseplate padding, floored to 0.01 mm', () => {
    const layout = expectOk(buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525.5 }, 'X'));
    // 297 − 7×42 = 3 → 1.5 a side; 525.5 − 12×42 = 21.5 → 10.75 a side
    expect(layout.baseplateParams).toMatchObject({
      syncWithLayout: true,
      paddingLeft: 1.5,
      paddingRight: 1.5,
      paddingFront: 10.75,
      paddingBack: 10.75,
    });
  });

  it('keeps the rest of the baseplate settings', () => {
    const withMagnets = createTestLayout({
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true, syncWithLayout: false },
    });
    const layout = expectOk(
      buildDrawerLinkLayout(withMagnets, { widthMm: 300, depthMm: 300 }, 'X')
    );
    expect(layout.baseplateParams?.magnetHoles).toBe(true);
    expect(layout.baseplateParams?.syncWithLayout).toBe(true);
  });

  it('measures fit against the layout pitch, including a separate depth pitch', () => {
    const custom = createTestLayout({ gridUnitMm: mm(40), gridUnitMmY: mm(50) });
    const layout = expectOk(buildDrawerLinkLayout(custom, { widthMm: 410, depthMm: 410 }, 'X'));
    expect(layout.drawer.width).toBe(10);
    expect(layout.drawer.depth).toBe(8);
    expect(layout.baseplateParams?.paddingLeft).toBe(5);
    expect(layout.baseplateParams?.paddingFront).toBe(5);
  });

  it('never pads below zero when a decimal pitch fits exactly', () => {
    const decimal = createTestLayout({ gridUnitMm: mm(41.6) });
    const layout = expectOk(
      buildDrawerLinkLayout(decimal, { widthMm: 124.8, depthMm: 124.8 }, 'X')
    );
    expect(layout.drawer.width).toBe(3);
    expect(layout.baseplateParams?.paddingLeft).toBe(0);
    expect(layout.baseplateParams?.paddingFront).toBe(0);
  });

  it('sets the drawer height from a measured height and caps the first layer to it', () => {
    const layout = expectOk(
      buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525, heightMm: 18 }, 'X')
    );
    expect(layout.drawer.height).toBeCloseTo(2.57, 2);
    expect(layout.drawer.measuredMm?.height).toBe(18);
    expect(layout.layers[0]?.height).toBe(2);
  });

  it('keeps the layout height when the link has none', () => {
    const layout = expectOk(buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525 }, 'X'));
    expect(layout.drawer.height).toBe(base.drawer.height);
    expect(layout.layers[0]?.height).toBe(base.layers[0]?.height);
  });

  it('names the layout from the link, or the fallback', () => {
    expect(
      expectOk(buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525, name: 'Alex' }, 'X')).name
    ).toBe('Alex');
    expect(expectOk(buildDrawerLinkLayout(base, { widthMm: 297, depthMm: 525 }, 'X')).name).toBe(
      'X'
    );
  });

  it('accepts the exact one-unit and fifty-unit bounds', () => {
    expect(isErr(buildDrawerLinkLayout(base, { widthMm: 42, depthMm: 2100 }, 'X'))).toBe(false);
  });

  it.each([
    [41, 300],
    [300, 41.9],
    [2100.5, 300],
  ])('rejects %s × %s mm, which no whole-unit grid fits', (widthMm, depthMm) => {
    const error = expectErr(buildDrawerLinkLayout(base, { widthMm, depthMm }, 'X'));
    expect(error.code).toBe('VALIDATION_IMPORT_FAILED');
  });
});

describe('isFirstVisitLayout', () => {
  function library(entries = 1) {
    const lib = createTestLibrary();
    const [first] = lib.entries;
    if (first === undefined) throw new Error('test library has no entry');
    return {
      ...lib,
      entries: Array.from({ length: entries }, (_, i) => ({
        ...first,
        id: i === 0 ? first.id : (`other-${i}` as typeof first.id),
      })),
    };
  }

  it('is true for the lone empty layout this page load seeded', () => {
    expect(isFirstVisitLayout(library(), createTestLayout(), true)).toBe(true);
  });

  it('is false for a library this load found or migrated rather than seeded', () => {
    expect(isFirstVisitLayout(library(), createTestLayout(), false)).toBe(false);
  });

  it('is false once there is a second layout', () => {
    expect(isFirstVisitLayout(library(2), createTestLayout(), true)).toBe(false);
  });

  it('is false once a bin is placed', () => {
    const layout = createTestLayout({ bins: [createTestBin()] });
    expect(isFirstVisitLayout(library(), layout, true)).toBe(false);
  });
});
