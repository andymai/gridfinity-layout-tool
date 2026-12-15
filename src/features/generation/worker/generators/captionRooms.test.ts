// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { makeCutout } from './__kernel-tests__/scenarioTypes';
import { loadTestFonts } from '@/test/loadTestFonts';
import { otherCaptionRooms } from './captionRooms';
import { planTypeStem } from './typeStemGuard';
import { deriveDimensions } from './pipeline/context';
import { computeFloorTextLayout } from './floorTextLayout';
import { planLabelTextOverflow, plateFitOptions } from './labelTextFit';
import { plateTextFits } from './labelPlateBuilder';
import { planPlateSeats } from './labelPlateGenerator';
import { lidElementCaption, lidTextElements, pocketCaption } from './captionHosts';
import { lidTextHost } from './lidTextBuilder';
import { fitTextSize } from './textBuilder';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { resolveLidInputs } from '@/shared/utils/lidInputs';
import { sizeStepFits, sizeStepSizes } from '@/shared/utils/sizeStep';
import { STEM_FIX_GROWTH } from '@/shared/utils/typePlan';

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 30_000);

const words = (n: number): string => Array.from({ length: n }, (_, i) => `W${i}X`).join(' ');

/** A short wall caption at a fixed 3 mm: the finest stem, on a wall with room to spare. */
const walled: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 3,
  height: 6,
  textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed', fixedSize: 3, minFontSize: 3 },
  surfaceText: { walls: { front: 'AB' } },
};
const small: BinParams = { ...walled, width: 1, depth: 1 };
const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, relieveInterior: false };

const pocketed = (label: string, base: BinParams = walled): BinParams => ({
  ...base,
  base: { ...base.base, solid: true },
  cutouts: [makeCutout({ x: 20, y: 20, width: 12, depth: 12, label, engraveLabel: true })],
});

const printsPocket = (p: BinParams): boolean => {
  const dim = deriveDimensions(p, false);
  const [cutout] = p.cutouts;
  if (!cutout) return false;
  const caption = pocketCaption(
    cutout,
    cutout.label,
    p.textDefaults,
    dim.innerW,
    dim.innerD,
    undefined
  );
  return caption !== null && fitTextSize(caption.host) !== null;
};

const printsLidElement = (p: BinParams): boolean => {
  const { cutouts } = resolveLidInputs(p);
  if (!cutouts) return false;
  const [element] = lidTextElements(cutouts);
  if (!element) return false;
  const caption = lidElementCaption(element.instance, element.label, cutouts);
  return caption !== null && fitTextSize(caption.host) !== null;
};

/** Each kind: a design whose caption has between 3 mm and the fix step's 4.5 mm of room. */
const tight: Record<string, { design: BinParams; prints: (p: BinParams) => boolean }> = {
  pocket: { design: pocketed(words(14)), prints: printsPocket },
  plate: {
    design: {
      ...walled,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
      compartments: {
        cols: 1,
        rows: 1,
        thickness: 1.2,
        cells: [0],
        compartmentTexts: [words(14)],
      },
    },
    prints: (p) => planLabelTextOverflow(p).length === 0,
  },
  'board plate': {
    design: {
      ...walled,
      base: { ...walled.base, solid: true },
      cutouts: [
        makeCutout({
          x: 40,
          y: 10,
          width: 25,
          depth: 20,
          cutDepth: 8,
          label: words(8),
          labelMode: 'socket',
          textAnchor: 'top',
        }),
      ],
    },
    prints: (p) => {
      const seats = planPlateSeats(p, deriveDimensions(p, false));
      const opts = plateFitOptions(p);
      return (
        seats.length > 0 &&
        seats.every((seat) => plateTextFits({ widthU: seat.plateWidthU, text: seat.text }, opts))
      );
    },
  },
  floor: {
    design: { ...small, surfaceText: { walls: { front: 'AB' }, floorText: words(10) } },
    prints: (p) => computeFloorTextLayout(p, deriveDimensions(p, false)) !== null,
  },
  lid: {
    design: { ...small, lid, surfaceText: { walls: { front: 'AB' }, lidText: words(10) } },
    prints: (p) => {
      const host = lidTextHost(resolveLidInputs(p));
      return host !== null && fitTextSize(host) !== null;
    },
  },
  'lid text element': {
    design: {
      ...small,
      lid: {
        ...lid,
        cutouts: [
          makeCutout({
            shape: 'text',
            x: 8,
            y: 14,
            width: 20,
            depth: 8,
            cutDepth: 0.6,
            label: words(8),
            engraveLabel: true,
          }),
        ],
      },
    },
    prints: printsLidElement,
  },
};

/** What "Increase the size" in the type panel writes for this report. */
const afterSizeStep = (params: BinParams): BinParams => {
  const stem = planTypeStem(params);
  const { textDefaults } = params;
  const grown = Math.max(textDefaults.fixedSize, textDefaults.minFontSize) * STEM_FIX_GROWTH;
  return {
    ...params,
    textDefaults: {
      ...textDefaults,
      sizeMode: 'fixed',
      ...sizeStepSizes(textDefaults, grown, stem?.minRoomMm),
    },
  };
};

describe('otherCaptionRooms', () => {
  it('lists no room for a design whose only captions are on walls and tabs', () => {
    expect(otherCaptionRooms(walled, deriveDimensions(walled, false))).toEqual([]);
  });

  it.each(Object.entries(tight))('lists the room of a %s caption that prints now', (_, kind) => {
    const rooms = otherCaptionRooms(kind.design, deriveDimensions(kind.design, false));
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toBeGreaterThan(3);
    expect(rooms[0]).toBeLessThan(3 * STEM_FIX_GROWTH);
  });

  it('skips a caption that does not print now, which no size step can drop', () => {
    const design = pocketed(words(40));
    expect(printsPocket(design)).toBe(false);
    expect(otherCaptionRooms(design, deriveDimensions(design, false))).toEqual([]);
  });

  it('skips pocket captions on a bin that cuts no pockets', () => {
    const solid = pocketed(words(14));
    const hollow = { ...solid, base: { ...solid.base, solid: false } };
    expect(otherCaptionRooms(hollow, deriveDimensions(hollow, false))).toEqual([]);
  });
});

describe('the size step of the stroke fix', () => {
  it.each(Object.entries(tight))('keeps a %s caption that prints now', (_, kind) => {
    expect(kind.prints(kind.design)).toBe(true);
    const stepped = afterSizeStep(kind.design);
    expect(stepped.textDefaults.minFontSize).toBeGreaterThan(3);
    expect(sizeStepFits(3, planTypeStem(kind.design)?.minRoomMm)).toBe(true);
    expect(kind.prints(stepped)).toBe(true);
  });

  it('offers no step under auto defaults while a lid text element, which keeps a fixed size, prints in a room under the smallest size', () => {
    const element = tight['lid text element'];
    if (!element) throw new Error('missing fixture');
    const auto: BinParams = {
      ...element.design,
      textDefaults: {
        ...element.design.textDefaults,
        sizeMode: 'auto',
        minFontSize: 3 * STEM_FIX_GROWTH,
      },
    };
    expect(element.prints(auto)).toBe(true);
    expect(sizeStepFits(auto.textDefaults.minFontSize, planTypeStem(auto)?.minRoomMm)).toBe(false);
  });

  it.each(Object.entries(tight))(
    'offers no step while a %s caption prints in a room under the smallest size',
    (_, kind) => {
      const under: BinParams = {
        ...kind.design,
        textDefaults: { ...kind.design.textDefaults, minFontSize: 3 * STEM_FIX_GROWTH },
      };
      expect(kind.prints(under)).toBe(true);
      const stem = planTypeStem(under);
      expect(sizeStepFits(under.textDefaults.minFontSize, stem?.minRoomMm)).toBe(false);
    }
  );
});
