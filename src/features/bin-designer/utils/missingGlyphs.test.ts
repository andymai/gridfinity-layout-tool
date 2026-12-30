// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { loadTestTypeMeasurer } from '@/test/testTypeMeasurer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, Cutout, TextMode } from '@/features/bin-designer/types';
import { captionFaces, findMissingGlyphs } from '@/features/bin-designer/utils/missingGlyphs';

const measurer = loadTestTypeMeasurer(['atkinson', 'allerta-stencil']);

function wallParams(text: string, mode: TextMode): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, font: 'atkinson', mode },
    surfaceText: { walls: { front: text } },
  };
}

const missing = (params: BinParams) => findMissingGlyphs(captionFaces(params), measurer);

describe('findMissingGlyphs', () => {
  it('names the Ø of a through-cut Ø8 against the stencil font', () => {
    expect(missing(wallParams('Ø8', 'through-cut'))).toEqual([
      { font: 'allerta-stencil', chars: ['Ø'] },
    ]);
  });

  it('names each Cyrillic letter of a through-cut Болти, in the case that is cut', () => {
    const params = wallParams('Болти', 'through-cut');
    expect(
      missing({ ...params, textDefaults: { ...params.textDefaults, textCase: 'as-typed' } })
    ).toEqual([{ font: 'allerta-stencil', chars: ['Б', 'о', 'л', 'т', 'и'] }]);
    expect(
      missing({ ...params, textDefaults: { ...params.textDefaults, textCase: 'upper' } })
    ).toEqual([{ font: 'allerta-stencil', chars: ['Б', 'О', 'Л', 'Т', 'И'] }]);
  });

  it('finds nothing missing in a through-cut 8', () => {
    expect(missing(wallParams('8', 'through-cut'))).toEqual([]);
  });

  it('finds nothing missing in an engraved Ø8 in the default font', () => {
    expect(missing(wallParams('Ø8', 'engrave'))).toEqual([]);
  });

  it('checks inside wall, floor, lid and label tab text', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, font: 'atkinson', mode: 'engrave' },
      surfaceText: {
        walls: { back: 'Ж' },
        wallFaces: { back: 'inside' },
        floorText: 'Д',
        lidText: 'Ф',
      },
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['Щ'] },
    };
    expect(missing(params)).toEqual([{ font: 'atkinson', chars: ['Ж', 'Д', 'Ф', 'Щ'] }]);
  });

  it('skips the lid text while the lid is off', () => {
    const params: BinParams = {
      ...wallParams('8', 'through-cut'),
      surfaceText: { lidText: 'Ø' },
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: false },
    };
    expect(missing(params)).toEqual([]);
  });

  it('checks only the tab captions that the tabs print', () => {
    const params: BinParams = {
      ...wallParams('8', 'through-cut'),
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, span: true, rowTexts: ['8'] },
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['Ø8'] },
    };
    expect(missing(params)).toEqual([]);
  });

  it('checks socket plate text in the engrave font, since a plate is never cut through', () => {
    const params: BinParams = {
      ...wallParams('8', 'through-cut'),
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' },
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['Ø8'] },
    };
    expect(missing(params)).toEqual([]);
  });

  it('checks the plate of a low front in the engrave font', () => {
    const base = wallParams('', 'through-cut');
    const plate = (text: string): BinParams => ({
      ...base,
      height: 6,
      lowFront: { side: 'front', heightMm: 13, angleDeg: 45, label: { plates: 'wide', text } },
    });
    expect(missing(plate('Ø8'))).toEqual([]);
    expect(missing(plate('漢'))).toEqual([{ font: 'atkinson', chars: ['漢'] }]);
  });

  it('checks the floor in the font it engraves with, since a floor cannot be cut through', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, font: 'atkinson', mode: 'through-cut' },
      surfaceText: { floorText: 'Ø8' },
    };
    expect(missing(params)).toEqual([]);
  });

  describe('cutout captions', () => {
    const cutout = (overrides: Partial<Cutout>): Cutout => ({
      id: 'c1',
      shape: 'rectangle',
      x: 0,
      y: 0,
      width: 15,
      depth: 15,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      scoopRadiusW: 0,
      scoopRadiusD: 0,
      ...overrides,
    });
    const stencil = { font: 'allerta-stencil' as const };
    const withCutouts = (cutouts: Cutout[], mode: TextMode = 'engrave'): BinParams => ({
      ...wallParams('', mode),
      cutouts,
    });

    it('names the Ø of an engraved Ø8 beside a cutout in Allerta Stencil', () => {
      const params = withCutouts([cutout({ label: 'Ø8', engraveLabel: true, textStyle: stencil })]);
      expect(missing(params)).toEqual([{ font: 'allerta-stencil', chars: ['Ø'] }]);
    });

    it('checks each caption of a repeat', () => {
      const params = withCutouts([
        cutout({
          label: '8',
          engraveLabel: true,
          textStyle: stencil,
          array: {
            mode: 'grid',
            cols: 2,
            rows: 1,
            pitchX: 20,
            pitchY: 20,
            count: 1,
            radius: 0,
            startAngle: 0,
            rotateToCenter: false,
            labels: ['8', 'Ø'],
          },
        }),
      ]);
      expect(missing(params)).toEqual([{ font: 'allerta-stencil', chars: ['Ø'] }]);
    });

    it('checks a through-cut cutout caption in its own font, since it is engraved', () => {
      const params = withCutouts([cutout({ label: 'Ø8', engraveLabel: true })], 'through-cut');
      expect(missing(params)).toEqual([]);
    });

    it('skips a hidden cutout and one whose label is not engraved', () => {
      const params = withCutouts([
        cutout({ id: 'a', label: 'Ø8', engraveLabel: true, textStyle: stencil, hidden: true }),
        cutout({ id: 'b', label: 'Ø8', engraveLabel: false, textStyle: stencil }),
      ]);
      expect(missing(params)).toEqual([]);
    });

    it('checks lid text elements while the lid prints text', () => {
      const element = cutout({
        shape: 'text',
        label: 'Ø8',
        engraveLabel: true,
        textStyle: stencil,
      });
      const params: BinParams = {
        ...wallParams('', 'engrave'),
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, cutouts: [element] },
      };
      expect(missing(params)).toEqual([{ font: 'allerta-stencil', chars: ['Ø'] }]);
      expect(missing({ ...params, lid: { ...params.lid, enabled: false } })).toEqual([]);
    });
  });
});
