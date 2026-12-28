// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { loadTestTypeMeasurer } from '@/test/testTypeMeasurer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, TextMode } from '@/features/bin-designer/types';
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

  it('checks the floor in the font it engraves with, since a floor cannot be cut through', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, font: 'atkinson', mode: 'through-cut' },
      surfaceText: { floorText: 'Ø8' },
    };
    expect(missing(params)).toEqual([]);
  });
});
