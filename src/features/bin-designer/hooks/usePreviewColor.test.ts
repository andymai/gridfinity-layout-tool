// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  DEFAULT_PREVIEW_COLOR,
  getContrastingTextColor,
  readPreviewColor,
  savePreviewColor,
  usePreviewColor,
  drawingTone,
} from './usePreviewColor';

const DARK = 'hsl(0, 0%, 13%)';
const LIGHT = 'hsl(0, 0%, 98%)';

describe('getContrastingTextColor', () => {
  it('uses dark text on light fills (no white-on-white)', () => {
    expect(getContrastingTextColor('#ffffff')).toBe(DARK);
    expect(getContrastingTextColor('#d4d8dc')).toBe(DARK); // default preview color
  });

  it('uses light text on dark fills (no black-on-black)', () => {
    expect(getContrastingTextColor('#000000')).toBe(LIGHT);
    expect(getContrastingTextColor('#222222')).toBe(LIGHT);
    expect(getContrastingTextColor('#1e3a8a')).toBe(LIGHT); // dark blue
  });

  it('is hue-aware: bright yellow is perceptually light so it gets dark text', () => {
    // A naive value/lightness check would mis-call yellow as dark; relative
    // luminance weights green/red heavily, so yellow reads bright.
    expect(getContrastingTextColor('#f5e000')).toBe(DARK);
  });
});

describe('the preview color', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('reaches everything on the page that shows it, and the next page', () => {
    const [scene, editor] = [renderHook(usePreviewColor), renderHook(usePreviewColor)];
    expect(scene.result.current).toBe(DEFAULT_PREVIEW_COLOR);
    act(() => savePreviewColor('#ff0000'));
    expect([scene.result.current, editor.result.current]).toEqual(['#ff0000', '#ff0000']);
    expect(readPreviewColor()).toBe('#ff0000');
  });

  describe('on a page without storage', () => {
    beforeEach(() => {
      const blocked = () => {
        throw new DOMException('blocked', 'SecurityError');
      };
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    });

    it('still changes, also for what opens later', () => {
      const scene = renderHook(usePreviewColor);
      expect(scene.result.current).toBe(DEFAULT_PREVIEW_COLOR);
      act(() => savePreviewColor('#ff0000'));
      expect(scene.result.current).toBe('#ff0000');
      scene.unmount();
      expect(renderHook(usePreviewColor).result.current).toBe('#ff0000');
    });

    it('gives way to a color that could be stored since', () => {
      savePreviewColor('#ff0000');
      vi.restoreAllMocks();
      savePreviewColor('#00ff00');
      localStorage.setItem('gridfinity-designer-preview-color', '#0000ff');
      expect(readPreviewColor()).toBe('#0000ff');
    });
  });
});

describe('drawingTone', () => {
  it('marks only a drawing filled with a blue the highlight would vanish on', () => {
    expect(drawingTone('#3b82f6')).toBe('on-blue');
    expect(drawingTone('#d4d8dc')).toBe('');
  });
});
