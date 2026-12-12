import { describe, it, expect, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDesignHasText } from './useDesignHasText';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLayoutStore } from '@/core/store/layout';
import { designId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';

const DESIGN = 'design-1';

function hasText(linkedDesignId: string, label: string): boolean {
  useDesignerStore.setState({
    currentDesignId: DESIGN,
    params: { ...DEFAULT_BIN_PARAMS, label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } },
  });
  useLayoutStore.setState({
    layout: createTestLayout({
      bins: [createTestBin({ linkedDesignId: designId(linkedDesignId), label })],
    }),
  });
  return renderHook(() => useDesignHasText()).result.current;
}

describe('useDesignHasText', () => {
  afterEach(() => {
    resetAllStores();
  });

  it('counts a linked bin label that captions the blank tab', () => {
    expect(hasText(DESIGN, 'Bolts')).toBe(true);
  });

  it('ignores bins linked to another design', () => {
    expect(hasText('another-design', 'Bolts')).toBe(false);
  });

  it('ignores a linked bin without a label', () => {
    expect(hasText(DESIGN, '')).toBe(false);
  });
});
