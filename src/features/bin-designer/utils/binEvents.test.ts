import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  trackSizeEdit,
  trackSplitView,
  trackViewToolUsed,
} from '@/shared/analytics/posthog/editorEvents';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { trackBinSizeEdit, trackBinSplitView, trackBinTool } from './binEvents';

vi.mock('@/shared/analytics/posthog/editorEvents', () => ({
  trackSizeEdit: vi.fn(),
  trackSplitView: vi.fn(),
  trackViewToolUsed: vi.fn(),
}));

function useEverything(): void {
  trackBinTool('xray');
  trackBinSplitView('exploded', 'assembled');
  trackBinSizeEdit('width', 'in_field');
}

describe('binEvents', () => {
  const { itemKind } = useDesignerStore.getInitialState();
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => useDesignerStore.setState({ itemKind }));

  it('counts what is done to a bin', () => {
    useDesignerStore.setState({ itemKind: 'bin' });
    useEverything();
    expect(trackViewToolUsed).toHaveBeenCalledWith('designer', 'xray');
    expect(trackSplitView).toHaveBeenCalledWith('designer', 'exploded', 'assembled');
    expect(trackSizeEdit).toHaveBeenCalledWith('designer', 'width', 'in_field');
  });

  it.each(['toolRack', 'importedMesh'] as const)('counts nothing for %s', (kind) => {
    useDesignerStore.setState({ itemKind: kind });
    useEverything();
    expect(trackViewToolUsed).not.toHaveBeenCalled();
    expect(trackSplitView).not.toHaveBeenCalled();
    expect(trackSizeEdit).not.toHaveBeenCalled();
  });
});
