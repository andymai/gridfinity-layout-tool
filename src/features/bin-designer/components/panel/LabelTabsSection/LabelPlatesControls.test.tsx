import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { bridgeManager } from '@/shared/generation/bridge';
import { boxStl } from '@/test/meshFixtures';
import { resetAllStores } from '@/test/testUtils';
import { LabelPlatesControls } from './LabelPlatesControls';

vi.mock('@/shared/exportDestination/deliverExport', () => ({
  deliverExport: vi.fn(async () => true),
}));

function setSocketModeParams() {
  useDesignerStore.setState({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 1,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        rows: 1,
        cells: [0, 1],
        compartmentTexts: ['SCREWS'],
      },
    },
  });
}

describe('LabelPlatesControls', () => {
  beforeEach(() => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS } });
  });

  it('renders nothing outside socket mode', () => {
    const { container } = render(<LabelPlatesControls />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists derived plates with width and text (blank fallback)', () => {
    setSocketModeParams();
    render(<LabelPlatesControls />);
    expect(screen.getByText('Label plates')).toBeInTheDocument();
    expect(screen.getByText('SCREWS')).toBeInTheDocument();
    expect(screen.getAllByText('1U')).toHaveLength(2);
    expect(screen.getByText('(blank)')).toBeInTheDocument();
  });

  it('hides the plates from the 3D preview without touching the design', () => {
    setSocketModeParams();
    const paramsBefore = useDesignerStore.getState().params;
    render(<LabelPlatesControls />);

    const toggle = screen.getByRole('switch', { name: 'Show in 3D preview' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);

    expect(useDesignerStore.getState().ui.showLabelPlates).toBe(false);
    expect(useDesignerStore.getState().params).toBe(paramsBefore);
    useDesignerStore.getState().setShowLabelPlates(true);
  });

  it('disables preview/export when no bridge is active', () => {
    setSocketModeParams();
    render(<LabelPlatesControls />);
    expect(screen.getByRole('button', { name: 'Preview plates' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Export plates' })).toBeDisabled();
  });

  describe('plates with a fault', () => {
    const exportLabelPlates = vi.fn();
    const toasts = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);
    const warning = /^The shape of a label plate has a fault/;

    beforeEach(() => {
      resetAllStores();
      vi.mocked(deliverExport).mockClear();
      exportLabelPlates.mockResolvedValue({ data: boxStl({ open: true }), faceGroups: [] });
      vi.spyOn(bridgeManager, 'get').mockReturnValue({ exportLabelPlates } as never);
      vi.spyOn(bridgeManager, 'subscribe').mockImplementation((listener) => {
        listener(true);
        return () => undefined;
      });
      setSocketModeParams();
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('show the warning in the window, where Tab reaches the button', async () => {
      const user = userEvent.setup();
      render(<LabelPlatesControls />);
      await user.click(screen.getByRole('button', { name: 'Export plates' }));
      await user.click(screen.getByRole('button', { name: 'Download STL' }));

      const dialog = screen.getByRole('dialog');
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(warning);
      expect(toasts()).toEqual([]);
      expect(deliverExport).not.toHaveBeenCalled();

      const anyway = within(dialog).getByRole('button', { name: 'Download anyway' });
      for (let i = 0; i < 20 && document.activeElement !== anyway; i++) await user.tab();
      expect(anyway).toHaveFocus();
      await user.keyboard('{Enter}');

      await waitFor(() => expect(toasts()).toEqual(['Label plates exported']));
      expect(deliverExport).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    async function actDuringExport(action: (user: UserEvent) => Promise<void>): Promise<void> {
      const user = userEvent.setup();
      let finish: (result: object) => void = () => undefined;
      exportLabelPlates.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      render(<LabelPlatesControls />);
      await user.click(screen.getByRole('button', { name: 'Export plates' }));
      await user.click(screen.getByRole('button', { name: 'Download STL' }));
      await action(user);
      await act(async () => finish({ data: boxStl({ open: true }), faceGroups: [] }));
    }

    it('give a message when the window closed during the export', async () => {
      await actDuringExport((user) => user.keyboard('{Escape}'));
      await waitFor(() => expect(toasts()).toEqual([expect.stringMatching(warning)]));
    });

    it('show the warning when the format changed during the export', async () => {
      await actDuringExport((user) => user.click(screen.getByRole('radio', { name: 'STEP' })));
      expect(await screen.findByRole('alert')).toHaveTextContent(warning);
    });
  });

  it('stacks the preview and export buttons rather than wrapping their labels', () => {
    setSocketModeParams();
    render(<LabelPlatesControls />);
    const preview = screen.getByRole('button', { name: 'Preview plates' });
    const exportButton = screen.getByRole('button', { name: 'Export plates' });
    expect(preview.parentElement).toHaveClass('flex', 'flex-wrap');
    for (const button of [preview, exportButton]) {
      expect(button).toHaveClass('flex-1', 'min-w-fit');
      expect(button).not.toHaveClass('w-full');
    }
  });
});
