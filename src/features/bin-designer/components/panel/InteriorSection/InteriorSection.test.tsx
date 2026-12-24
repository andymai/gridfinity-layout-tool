import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { InteriorSection } from './InteriorSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '../../../constants';
import { DEFAULT_TRAY_BOTTOM } from '../../../types';
import type { InteriorCard } from '../../../types';
import en from '@/i18n/locales/en';
import type * as StartScanModule from '../../../utils/startScan';

vi.mock('./InteriorModes', () => ({
  InteriorModeContent: ({ card }: { card: InteriorCard }) => (
    <div data-testid={`content-${card}`}>Content</div>
  ),
}));

// Mock the hook
const mockSelectCard = vi.fn();
const mockSetStyle = vi.fn();
const view = vi.hoisted(() => ({ card: 'standard', isDesktop: true }));
vi.mock('./useInteriorSection', () => ({
  useInteriorSection: () => ({
    state: { style: 'standard', card: view.card, isSlotted: false, isSolid: false },
    handlers: { setStyle: mockSetStyle, selectCard: mockSelectCard },
  }),
}));
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ isDesktop: view.isDesktop }),
}));
const mockStartScan = vi.hoisted(() => vi.fn());
const mockStartToolSet = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/startScan', async (importOriginal) => ({
  ...(await importOriginal<typeof StartScanModule>()),
  startScan: mockStartScan,
  startToolSet: mockStartToolSet,
}));

describe('InteriorSection', () => {
  beforeEach(() => {
    mockSelectCard.mockClear();
    mockSetStyle.mockClear();
    view.card = 'standard';
    view.isDesktop = true;
  });

  it('offers scanning under the tiles in a divided bin, switching on the way in', () => {
    render(<InteriorSection />);
    const link = screen.getByRole('button', { name: en['binDesigner.interior.scanLink'] });
    expect(link).toHaveAttribute('data-help-target', 'bd-scan-tool');

    fireEvent.click(link);
    expect(mockStartScan).toHaveBeenCalledWith('interior_link', { phone: false });
  });

  it('leaves the link out on Custom cutouts, which has its own scan button', () => {
    view.card = 'solid';
    render(<InteriorSection />);
    expect(screen.queryByText(en['binDesigner.interior.scanLink'])).toBeNull();
  });

  it('offers a tool set under the tiles on desktop, beside the scan link', () => {
    render(<InteriorSection />);
    const link = screen.getByRole('button', {
      name: new RegExp(`^${en['binDesigner.toolSets.addTitle']}`),
    });
    expect(link).toHaveAttribute('data-help-target', 'bd-tool-set');
    expect(link).toHaveTextContent(en['settings.experimental']);
    fireEvent.click(link);
    expect(mockStartToolSet).toHaveBeenCalledTimes(1);

    cleanup();
    view.isDesktop = false;
    render(<InteriorSection />);
    expect(screen.queryByText(en['binDesigner.toolSets.addTitle'])).toBeNull();
  });

  it('offers the phone scan off desktop', () => {
    view.isDesktop = false;
    render(<InteriorSection />);
    fireEvent.click(screen.getByRole('button', { name: en['binDesigner.interior.scanLink'] }));
    expect(mockStartScan).toHaveBeenCalledWith('interior_link', { phone: true });
  });

  it('offers the four modes as tiles', () => {
    render(<InteriorSection />);

    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radiogroup', { name: 'Interior' })).toBeInTheDocument();
  });

  it("shows only the chosen mode's caption and editor", () => {
    render(<InteriorSection />);

    expect(screen.getByRole('radio', { name: 'Grid dividers' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.getByTestId('content-standard')).toBeInTheDocument();
    expect(screen.queryByTestId('content-bento')).not.toBeInTheDocument();
  });

  it('calls selectCard when a tile is chosen', () => {
    render(<InteriorSection />);

    fireEvent.click(screen.getByRole('radio', { name: 'Removable dividers' }));

    expect(mockSelectCard).toHaveBeenCalledWith('slotted');
  });

  it('selects bento without touching the style', () => {
    render(<InteriorSection />);

    fireEvent.click(screen.getByRole('radio', { name: /^Bento/ }));

    expect(mockSelectCard).toHaveBeenCalledWith('bento');
    expect(mockSetStyle).not.toHaveBeenCalled();
  });

  it('plays a clip of the compartment editor beside the Grid dividers caption', () => {
    render(<InteriorSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Grid dividers' }));
    expect(screen.getByText(en['binDesigner.featureTip.compartments'])).toBeInTheDocument();
  });

  it('offers the scan clip on Custom cutouts only where the Cut editor opens', () => {
    view.card = 'solid';
    const { unmount } = render(<InteriorSection />);
    expect(screen.getByRole('button', { name: 'Watch a clip: Scan a tool' })).toBeInTheDocument();
    unmount();

    view.isDesktop = false;
    render(<InteriorSection />);
    expect(screen.queryByRole('button', { name: /^Watch a clip/ })).toBeNull();
  });

  it('offers no scan clip while cutouts are withheld', () => {
    const initial = useDesignerStore.getState().params;
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true, lightweightMode: 'interior' },
      },
    });
    view.card = 'solid';
    try {
      render(<InteriorSection />);
      expect(screen.queryByRole('button', { name: /^Watch a clip/ })).toBeNull();
    } finally {
      useDesignerStore.setState({ params: initial });
    }
  });

  describe('Removable tile gate', () => {
    const initial = useDesignerStore.getState().params;
    afterEach(() => {
      useDesignerStore.setState({ params: initial });
    });

    it('holds the chosen editor and says why when a custom shape blocks it', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } },
      });
      render(<InteriorSection />);

      expect(screen.getByRole('radio', { name: 'Grid dividers' })).toBeDisabled();
      expect(screen.getByText('Needs a rectangular footprint.')).toBeInTheDocument();
      expect(screen.getByTestId('content-standard').closest('[inert]')).not.toBeNull();
      expect(screen.getByRole('radio', { name: 'Custom cutouts' })).toHaveAttribute(
        'tabindex',
        '0'
      );
    });

    it('stays clickable while Solid is the current style', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          style: 'solid',
          base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
        },
      });
      render(<InteriorSection />);

      const removable = screen.getByRole('radio', { name: 'Removable dividers' });
      expect(removable).toBeEnabled();
      fireEvent.click(removable);
      expect(mockSelectCard).toHaveBeenCalledWith('slotted');
    });

    it('is gated on a Nesting body, with the floor reason', () => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: {
            ...DEFAULT_BIN_PARAMS.base,
            style: 'lid',
            trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true },
          },
        },
      });
      render(<InteriorSection />);

      const removable = screen.getByRole('radio', { name: 'Removable dividers' });
      expect(removable).toBeDisabled();
      expect(removable).toHaveAttribute('title', 'Not available with the lowered Nesting floor');
    });
  });
});
