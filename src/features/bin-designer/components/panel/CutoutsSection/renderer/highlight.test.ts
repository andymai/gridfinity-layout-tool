import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PREVIEW_COLOR,
  savePreviewColor,
} from '@/features/bin-designer/hooks/usePreviewColor';
import { HIGHLIGHT, highlightFor, useHighlight } from './highlight';

describe('the cutout board highlight', () => {
  afterEach(() => savePreviewColor(DEFAULT_PREVIEW_COLOR));

  it('follows the bin color', () => {
    const { result } = renderHook(() => useHighlight());
    expect(result.current).toBe(HIGHLIGHT);

    act(() => savePreviewColor('#3b82f6'));

    expect(result.current.accent.getHexString()).not.toBe(HIGHLIGHT.accent.getHexString());
    expect(result.current.handle.getHexString()).not.toBe(HIGHLIGHT.handle.getHexString());
  });

  it('hands out the same colors each time, so a memo can depend on them', () => {
    expect(highlightFor('#3b82f6')).toBe(highlightFor('#0ea5e9'));
  });
});
