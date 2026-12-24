import { describe, it, expect } from 'vitest';
import type { BinParams, CompartmentConfig, LabelTabConfig } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { TEXT_MAX_LENGTH } from '@/shared/types/bin';
import {
  LABEL_LIST_MAX_BYTES,
  LABEL_LIST_MAX_LINES,
  LABEL_LIST_MAX_TEXTS,
  labelListSlots,
  normalizeLabelList,
  withLabelListLine,
} from '@/shared/utils/labelList';

function design(
  compartments: Partial<CompartmentConfig> = {},
  label: Partial<LabelTabConfig> = {},
  extra: Partial<BinParams> = {}
): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 2,
    height: 4,
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, ...label },
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...compartments },
    ...extra,
  };
}

const THREE: Partial<CompartmentConfig> = { cols: 3, rows: 1, cells: [0, 1, 2] };

describe('withLabelListLine', () => {
  it('puts the text of the line on a single compartment', () => {
    const params = design({}, {}, { labelList: [['Screws'], ['Bolts']] });
    const variant = withLabelListLine(params, 1);
    expect(variant.compartments.compartmentTexts).toEqual(['Bolts']);
    expect('labelList' in variant).toBe(false);
    expect(params.labelList).toEqual([['Screws'], ['Bolts']]);
  });

  it('puts each text of the line on its compartment', () => {
    const params = design(
      THREE,
      {},
      {
        labelList: [
          ['M2', 'M3', 'M4'],
          ['M5', 'M6', 'M8'],
        ],
      }
    );
    expect(withLabelListLine(params, 1).compartments.compartmentTexts).toEqual(['M5', 'M6', 'M8']);
  });

  it('follows the reading order of the panel, top row first', () => {
    const params = design(
      { cols: 1, rows: 2, cells: [0, 1] },
      {},
      { labelList: [['Top', 'Bottom']] }
    );
    expect(labelListSlots(params)).toEqual({
      scope: 'compartment',
      indices: [1, 0],
    });
    expect(withLabelListLine(params, 0).compartments.compartmentTexts).toEqual(['Bottom', 'Top']);
  });

  it('puts the texts on the caption rows when the labels take a full row', () => {
    const params = design(
      { cols: 2, rows: 2, cells: [0, 1, 2, 3] },
      { span: true },
      { labelList: [['Front', 'Back']] }
    );
    expect(labelListSlots(params)).toEqual({ scope: 'row', indices: [0, 1] });
    const variant = withLabelListLine(params, 0);
    expect(variant.label.rowTexts).toEqual(['Front', 'Back']);
    expect(variant.compartments.compartmentTexts).toBeUndefined();
  });

  it('gives blank labels for the texts that a short line lacks', () => {
    const params = design(
      { ...THREE, compartmentTexts: ['old', 'old', 'old'] },
      {},
      { labelList: [['M2']] }
    );
    expect(withLabelListLine(params, 0).compartments.compartmentTexts).toEqual(['M2']);
  });

  it('ignores the texts of a long line that have no label', () => {
    const params = design(
      { cols: 2, rows: 1, cells: [0, 1] },
      {},
      { labelList: [['a', 'b', 'c']] }
    );
    expect(withLabelListLine(params, 0).compartments.compartmentTexts).toEqual(['a', 'b']);
  });

  it('blanks every label for a line that the list does not have', () => {
    const params = design(
      { ...THREE, compartmentTexts: ['x', 'y', 'z'] },
      {},
      { labelList: [['a']] }
    );
    expect(withLabelListLine(params, 5).compartments.compartmentTexts).toBeUndefined();
  });
});

describe('normalizeLabelList', () => {
  it('is absent for a value that is not a list or holds no text', () => {
    expect(normalizeLabelList(undefined)).toBeUndefined();
    expect(normalizeLabelList('a')).toBeUndefined();
    expect(normalizeLabelList([[], ['', ''], ['  ']])).toBeUndefined();
  });

  it('clamps each text like a compartment label and pops trailing blanks', () => {
    const long = 'x'.repeat(TEXT_MAX_LENGTH + 10);
    expect(normalizeLabelList([[long, 'b', '', '']])).toEqual([['x'.repeat(TEXT_MAX_LENGTH), 'b']]);
  });

  it('drops the lines with no text and keeps the order of the rest', () => {
    expect(normalizeLabelList([['a'], [''], 'junk', ['', 'b'], [3, 'c']])).toEqual([
      ['a'],
      ['', 'b'],
      ['', 'c'],
    ]);
  });

  it('keeps at most the line and text limits', () => {
    const lines = Array.from({ length: LABEL_LIST_MAX_LINES + 5 }, (_, i) => [`L${i}`]);
    const out = normalizeLabelList(lines);
    expect(out).toHaveLength(LABEL_LIST_MAX_LINES);
    expect(out?.[LABEL_LIST_MAX_LINES - 1]).toEqual([`L${LABEL_LIST_MAX_LINES - 1}`]);
    const wide = Array.from({ length: LABEL_LIST_MAX_TEXTS + 3 }, () => 't');
    expect(normalizeLabelList([wide])?.[0]).toHaveLength(LABEL_LIST_MAX_TEXTS);
  });

  it('keeps whole lines up to the byte budget of the list', () => {
    const lines = Array.from({ length: LABEL_LIST_MAX_LINES }, (_, i) =>
      Array.from({ length: LABEL_LIST_MAX_TEXTS }, () => `${i}`.padEnd(10, 'é'))
    );
    const out = normalizeLabelList(lines) ?? [];
    const bytes = new TextEncoder().encode(JSON.stringify(out)).length;
    expect(bytes).toBeLessThanOrEqual(LABEL_LIST_MAX_BYTES);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThan(LABEL_LIST_MAX_LINES);
    expect(out).toEqual(lines.slice(0, out.length));
    const withNext = new TextEncoder().encode(
      JSON.stringify(lines.slice(0, out.length + 1))
    ).length;
    expect(withNext).toBeGreaterThan(LABEL_LIST_MAX_BYTES);
  });

  it('stops reading input once it holds the most lines', () => {
    let reads = 0;
    const lines = Array.from({ length: LABEL_LIST_MAX_LINES * 10 }, () => {
      const line = ['a'];
      return new Proxy(line, {
        get(target, key, receiver) {
          if (key === 'slice') reads++;
          return Reflect.get(target, key, receiver) as unknown;
        },
      });
    });
    expect(normalizeLabelList(lines)).toHaveLength(LABEL_LIST_MAX_LINES);
    expect(reads).toBe(LABEL_LIST_MAX_LINES);
  });

  it('allows one text for each cell of the largest grid', () => {
    expect(LABEL_LIST_MAX_TEXTS).toBe(DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID ** 2);
  });
});
