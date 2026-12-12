import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTopGroupSummary } from './useTopGroupSummary';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';

function setLid(overrides: Partial<typeof DEFAULT_BIN_PARAMS.lid>) {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, lid: { ...DEFAULT_BIN_PARAMS.lid, ...overrides } },
  });
}

describe('useTopGroupSummary', () => {
  beforeEach(() => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS } });
  });

  it('names the stacking lip when the bin has a lip and no lid', () => {
    setLid({ enabled: false });
    const { result } = renderHook(() => useTopGroupSummary());
    expect(result.current).toBe('Stacking lip');
  });

  it('reports Off when there is no stacking lip even if the lid is enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      },
    });
    const { result } = renderHook(() => useTopGroupSummary());
    expect(result.current).toBe('Off');
  });

  it('summarizes a sliding lid on a bin without a stacking lip', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, attachment: 'slide' },
      },
    });
    const { result } = renderHook(() => useTopGroupSummary());
    expect(result.current).toBe('Sliding');
  });

  it('summarizes the magnetic attachment with its magnet dimensions', () => {
    setLid({
      enabled: true,
      attachment: 'magnetic',
      retentionMagnet: { diameter: 6, depth: 2, edgeMagnets: 0 },
    });
    const { result } = renderHook(() => useTopGroupSummary());
    expect(result.current).toMatch(/6\.0 × 2\.0 mm/);
  });

  it('summarizes click rails with coverage', () => {
    setLid({
      enabled: true,
      attachment: 'clickRails',
      clickRailCoverage: 50,
      clickRails: { front: true, back: true, left: true, right: true },
    });
    const { result } = renderHook(() => useTopGroupSummary());
    expect(result.current).toBe('50% rails');
  });
});
