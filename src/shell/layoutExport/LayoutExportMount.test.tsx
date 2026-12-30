import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useViewStore } from '@/core/store/view';
import { LayoutExportMount } from './LayoutExportMount';

vi.mock('@/shell/layoutExport', () => ({
  LayoutExportDialog: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      Layout export window
    </button>
  ),
}));

describe('LayoutExportMount', () => {
  beforeEach(() => resetAllStores());

  it('shows the window only while it is open', async () => {
    const { container } = render(<LayoutExportMount />);
    expect(container).toBeEmptyDOMElement();

    act(() => useViewStore.getState().setLayoutExportOpen(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Layout export window' }));
    expect(useViewStore.getState().layoutExportOpen).toBe(false);
    expect(container).toBeEmptyDOMElement();
  });
});
