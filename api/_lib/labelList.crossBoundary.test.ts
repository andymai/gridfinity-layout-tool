import { describe, expect, it } from 'vitest';

import { validateDesignerShare } from './designerValidation.js';
import { LABEL_TEXT_MAX_LENGTH } from './designerTextValidation.js';
import { CONSTRAINTS } from './designerValidationConstants.js';
import { filterDesignParamsContent } from './contentFilter.js';
import {
  LABEL_LIST_MAX_BYTES,
  LABEL_LIST_MAX_LINES,
  LABEL_LIST_MAX_TEXTS,
  normalizeLabelList,
} from '../../src/shared/utils/labelList.js';
import { TEXT_MAX_LENGTH } from '../../src/features/bin-designer/types/text.js';

function share(labelList: unknown) {
  const payload = {
    type: 'designer' as const,
    version: 1 as const,
    params: {
      width: 3,
      depth: 1,
      height: 6,
      style: 'standard',
      base: {
        style: 'magnet',
        magnetDiameter: 6.2,
        magnetDepth: 2.4,
        screwDiameter: 3,
        stackingLip: true,
      },
      compartments: { cols: 3, rows: 1, thickness: 1.2, cells: [0, 1, 2] },
      label: { enabled: true, support: 'bracket', depth: 12, width: 100, alignment: 'left' },
      walls: { front: 0, back: 0, left: 0, right: 0 },
      inserts: [],
      labelList,
    },
  };
  return validateDesignerShare(payload, Buffer.byteLength(JSON.stringify(payload), 'utf8'));
}

const fullList = (lines: number, texts: number, text = 't'): string[][] =>
  Array.from({ length: lines }, () => Array.from({ length: texts }, () => text));

describe('labelList limits on both sides', () => {
  it('uses the same limits on the client and the server', () => {
    expect(CONSTRAINTS.MAX_LABEL_LIST_LINES).toBe(LABEL_LIST_MAX_LINES);
    expect(CONSTRAINTS.MAX_LABEL_LIST_TEXTS).toBe(LABEL_LIST_MAX_TEXTS);
    expect(CONSTRAINTS.MAX_LABEL_LIST_BYTES).toBe(LABEL_LIST_MAX_BYTES);
    expect(LABEL_TEXT_MAX_LENGTH).toBe(TEXT_MAX_LENGTH);
  });

  it.each([
    ['ten-character', 'x'.repeat(10)],
    ['oversized', 'x'.repeat(TEXT_MAX_LENGTH + 5)],
    ['multi-byte', '漢'.repeat(TEXT_MAX_LENGTH)],
    ['escaped', '"\\'.repeat(TEXT_MAX_LENGTH)],
  ])('accepts the whole list that the client kept from %s texts', (_name, text) => {
    const clamped = normalizeLabelList(
      fullList(LABEL_LIST_MAX_LINES + 20, LABEL_LIST_MAX_TEXTS + 20, text)
    );
    expect(clamped?.[0]).toHaveLength(LABEL_LIST_MAX_TEXTS);
    expect(share(clamped).valid).toBe(true);
    expect(share(normalizeLabelList(fullList(LABEL_LIST_MAX_LINES + 20, 3))).valid).toBe(true);
  });

  it('refuses a list past the byte budget', () => {
    const list = fullList(25, LABEL_LIST_MAX_TEXTS, 'x'.repeat(10));
    expect(JSON.stringify(list).length).toBeGreaterThan(LABEL_LIST_MAX_BYTES);
    expect(JSON.stringify(list).length).toBeLessThan(CONSTRAINTS.MAX_PAYLOAD_BYTES);
    const result = share(list);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.error.message).toContain('bytes');
  });

  it('keeps a valid list through the share', () => {
    const labelList = [
      ['M2', 'M3', 'M4'],
      ['M5', 'M6', 'M8'],
    ];
    const result = share(labelList);
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.payload.params.labelList).toEqual(labelList);
  });

  it.each([
    ['too many lines', fullList(LABEL_LIST_MAX_LINES + 1, 1)],
    ['too many texts in a line', fullList(1, LABEL_LIST_MAX_TEXTS + 1)],
    ['a text that is too long', [['x'.repeat(TEXT_MAX_LENGTH + 1)]]],
    ['a text that is not a string', [['a', 3]]],
    ['a line that is not a list', ['a']],
    ['a list that is not a list', 'a'],
  ])('refuses %s', (_name, labelList) => {
    expect(share(labelList).valid).toBe(false);
  });
});

describe('labelList through the content filter', () => {
  it('reads every text in the list', () => {
    expect(filterDesignParamsContent({ labelList: [['ok'], ['ok', 'kys']] }).passed).toBe(false);
  });

  it('reads the last text of a list at its limits', () => {
    const list = fullList(LABEL_LIST_MAX_LINES, LABEL_LIST_MAX_TEXTS, 'ok');
    expect(filterDesignParamsContent({ labelList: list }).passed).toBe(true);
    list[LABEL_LIST_MAX_LINES - 1][LABEL_LIST_MAX_TEXTS - 1] = 'kys';
    expect(filterDesignParamsContent({ labelList: list }).passed).toBe(false);
  });

  it('fails closed on a list past its limits', () => {
    const list = fullList(LABEL_LIST_MAX_LINES + 1, LABEL_LIST_MAX_TEXTS, 'ok');
    expect(filterDesignParamsContent({ labelList: list }).passed).toBe(false);
  });
});
