import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BottomNavBar } from './BottomNavBar';
import { resetAllStores } from '@/test/testUtils';
import { useMobileStore } from '@/core/store/mobile';
import { useViewStore } from '@/core/store/view';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string) => {
    const translations: Record<string, string> = {
      'common.layers': 'Layers',
      'mobile.nav.bin': 'Bin',
      'common.categories': 'Categories',
      'mobile.nav.list': 'List',
      'header.export': 'Export',
    };
    return translations[key] || key;
  },
}));

describe('BottomNavBar', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<BottomNavBar />);
  });

  it('names each item by the text it shows', () => {
    render(<BottomNavBar />);
    const items = screen.getAllByRole('button');
    expect(items).toHaveLength(5);
    for (const item of items) expect(item).toHaveAccessibleName(item.textContent);
  });

  it('toggles mobile panel when nav item clicked', () => {
    render(<BottomNavBar />);
    const layersButton = screen.getByText('Layers').closest('button');
    if (layersButton) {
      fireEvent.click(layersButton);
      expect(useMobileStore.getState().activeMobilePanel).toBe('layers');
    }
  });

  it('opens the export window of the layout, and leaves the panel alone', () => {
    useMobileStore.setState({ activeMobilePanel: 'layers' });
    render(<BottomNavBar />);
    const exportButton = screen.getByRole('button', { name: 'Export' });
    expect(exportButton).not.toHaveAttribute('aria-pressed');

    fireEvent.click(exportButton);
    expect(useViewStore.getState().layoutExportOpen).toBe(true);
    expect(useMobileStore.getState().activeMobilePanel).toBe('layers');
  });

  it('marks active panel with aria-pressed', () => {
    useMobileStore.setState({ activeMobilePanel: 'layers' });
    render(<BottomNavBar />);
    const layersButton = screen.getByText('Layers').closest('button');
    expect(layersButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('has data-bottom-nav attribute', () => {
    const { container } = render(<BottomNavBar />);
    expect(container.querySelector('[data-bottom-nav]')).toBeInTheDocument();
  });
});
