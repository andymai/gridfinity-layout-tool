import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BinContextMenuDesignSection } from './BinContextMenuDesignSection';
import { resetAllStores, createTestBin } from '@/test/testUtils';

const linking = vi.hoisted(() => ({
  editLinkedDesign: vi.fn(),
  createDesignFromBin: vi.fn(),
  unlinkBin: vi.fn(),
}));

vi.mock('@/shared/components/ContextMenu', () => ({
  ContextMenuItem: ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button onClick={onClick}>{label}</button>
  ),
  ContextMenuDivider: () => <div data-testid="divider" />,
}));

vi.mock('@/features/design-linking/hooks', () => ({
  useLinkedDesign: () => ({ linkedDesign: null, hasLink: false }),
  useBinLinking: () => linking,
}));

vi.mock('@/features/design-linking/store', () => ({ useLinkingStore: () => vi.fn() }));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('BinContextMenuDesignSection', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('creates a design from the bin with no dialog, and closes the menu', () => {
    const bin = createTestBin();
    const onClose = vi.fn();
    render(<BinContextMenuDesignSection bin={bin} onClose={onClose} />);
    fireEvent.click(screen.getByText('designLinking.menu.createDesign'));
    expect(linking.createDesignFromBin).toHaveBeenCalledWith(bin.id);
    expect(onClose).toHaveBeenCalled();
  });
});
