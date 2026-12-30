// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportButtonPlace, layoutExportButtonPlace } from './exportButtonPlace';

const screenOf = (width: number, sideways: boolean): void => {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('matchMedia', () => ({ matches: sideways }));
};

describe('the place of the Export button', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it.each([
    ['a phone', 390, false, 'bottom', 'bottom'],
    ['a small phone on its side', 667, true, 'bottom', 'header'],
    ['a large phone on its side', 844, true, 'header', 'header'],
    ['a computer', 1440, false, 'header', 'header'],
  ])('on %s', (_, width, sideways, tools, layout) => {
    screenOf(width, sideways);
    expect(exportButtonPlace()).toBe(tools);
    expect(layoutExportButtonPlace()).toBe(layout);
  });
});
