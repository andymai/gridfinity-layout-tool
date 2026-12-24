// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { makeCutout } from './__kernel-tests__/scenarioTypes';
import {
  cutoutLabelMode,
  labelledCaptions,
  lidElementCaption,
  pocketCaption,
} from './captionHosts';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { CutoutArrayConfig } from '@/shared/types/bin';
import type { LidCutoutInputs } from '@/shared/utils/lidInputs';

const auto = {
  ...DEFAULT_TEXT_STYLE_DEFAULTS,
  sizeMode: 'auto' as const,
  anchor: 'top-left' as const,
};

const repeat = (labels?: string[]): CutoutArrayConfig => ({
  mode: 'grid',
  cols: 3,
  rows: 1,
  pitchX: 20,
  pitchY: 20,
  count: 1,
  radius: 0,
  startAngle: 0,
  rotateToCenter: false,
  ...(labels ? { labels } : {}),
});

describe('cutoutLabelMode', () => {
  it('engraves a through-cut, which would punch the floor', () => {
    expect(cutoutLabelMode('through-cut')).toBe('engrave');
    expect(cutoutLabelMode('emboss')).toBe('emboss');
    expect(cutoutLabelMode('flat')).toBe('flat');
  });
});

describe('labelledCaptions', () => {
  it('lists one caption per labelled instance, and skips blank and unengraved labels', () => {
    const captions = labelledCaptions([
      makeCutout({ id: 'a', label: ' M3 ', engraveLabel: true }),
      makeCutout({ id: 'b', label: '  ', engraveLabel: true }),
      makeCutout({ id: 'c', label: 'M4', engraveLabel: false }),
      makeCutout({ id: 'd', label: 'M5', engraveLabel: true, array: repeat(['A', 'B']) }),
    ]);
    expect(captions.map((c) => [c.master.id, c.label])).toEqual([
      ['a', 'M3'],
      ['d', 'A'],
      ['d', 'B'],
      ['d', 'M5'],
    ]);
  });

  it('engraves a repeat without a label list once, beside its master', () => {
    const captions = labelledCaptions([
      makeCutout({ label: 'M3', engraveLabel: true, array: repeat() }),
    ]);
    expect(captions).toHaveLength(1);
  });
});

describe('pocketCaption', () => {
  it('centers the caption in its box, whatever the design anchor says', () => {
    const caption = pocketCaption(
      makeCutout({ x: 20, y: 20, label: 'M3', engraveLabel: true }),
      'M3',
      auto,
      100,
      100,
      undefined
    );
    expect(caption?.host.style.anchor).toBe('center');
    expect(caption?.host.style.offset).toEqual({ x: 0, y: 0 });
    expect(caption?.host.style.sizeMode).toBe('auto');
  });

  it('sizes a text element at its fixed size and gives it the room around its center', () => {
    const element = makeCutout({ shape: 'text', x: 10, y: 40, width: 20, depth: 8, label: 'M3' });
    const caption = pocketCaption(element, 'M3', auto, 100, 100, undefined);
    expect(caption?.host.style.sizeMode).toBe('fixed');
    expect(caption?.host.availW).toBeCloseTo(40, 5);
    expect(caption?.mode).toBe('engrave');
  });
});

describe('lidElementCaption', () => {
  it("places the caption in the window's frame, shifted by the window's offset", () => {
    const cutouts: LidCutoutInputs = {
      shapes: [],
      window: { spanW: 80, spanD: 60, offsetX: 3, offsetY: -2 } as LidCutoutInputs['window'],
      topZ: 2,
      thickness: 2,
      textDefaults: { ...auto, mode: 'through-cut' },
    };
    const element = makeCutout({ shape: 'text', x: 30, y: 26, width: 20, depth: 8, label: 'LID' });
    const caption = lidElementCaption(element, 'LID', cutouts);
    expect(caption?.centerX).toBeCloseTo(-40 + 40 + 3, 5);
    expect(caption?.centerY).toBeCloseTo(-30 + 30 - 2, 5);
    expect(caption?.mode).toBe('engrave');
    expect(caption?.host.style.sizeMode).toBe('fixed');
  });
});
