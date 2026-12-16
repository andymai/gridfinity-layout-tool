// @vitest-environment node
import { parse } from 'opentype.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTestFont } from '@/test/testTypeMeasurer';
import { createTypeMeasurer, type GlyphFont } from './typeMeasurer';

let font: GlyphFont;

beforeAll(() => {
  font = parse(readTestFont('atkinson'));
});

describe('createTypeMeasurer', () => {
  it('measures a face that registers after an earlier miss', () => {
    const registry: { font?: GlyphFont } = {};
    const measurer = createTypeMeasurer(() => registry.font);

    expect(measurer.run('M4', 'atkinson')).toBeNull();
    expect(measurer.vertical('atkinson')).toBeNull();
    expect(measurer.stem('M4', 'atkinson')).toBeNull();
    expect(measurer.outline('M4', 'atkinson')).toBeNull();

    registry.font = font;

    expect(measurer.run('M4', 'atkinson')).not.toBeNull();
    expect(measurer.vertical('atkinson')).not.toBeNull();
    expect(measurer.stem('M4', 'atkinson')).not.toBeNull();
    expect(measurer.outline('M4', 'atkinson')).not.toBeNull();
  });

  it('keeps memoizing once the face is there', () => {
    const measurer = createTypeMeasurer(() => font);
    expect(measurer.run('M4', 'atkinson')).toBe(measurer.run('M4', 'atkinson'));
    expect(measurer.vertical('atkinson')).toBe(measurer.vertical('atkinson'));
    expect(measurer.outline('M4', 'atkinson')).toBe(measurer.outline('M4', 'atkinson'));
  });
});
