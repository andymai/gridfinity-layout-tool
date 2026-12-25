import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/core/store/settings';
import { resetAllStores } from '@/test/testUtils';
import { useModelEdges } from './useModelEdges';

const edges = (color: string, xray: boolean) =>
  renderHook(() => useModelEdges(color, xray)).result.current;

describe('useModelEdges', () => {
  beforeEach(() => resetAllStores());

  it.each([
    ['dark', '#6b7280', '#000000'],
    ['light', '#1f2937', '#6b7484'],
  ] as const)(
    'keeps the solid edge color for pictures in X-ray (%s mode)',
    (theme, model, solid) => {
      useSettingsStore.getState().updateSetting('theme', theme);
      expect(edges(model, false).color).toBe(solid);
      const xray = edges(model, true);
      expect(xray.color).not.toBe(solid);
      expect(xray.userData).toEqual({ inPictures: true, edgeColor: solid });
    }
  );
});
