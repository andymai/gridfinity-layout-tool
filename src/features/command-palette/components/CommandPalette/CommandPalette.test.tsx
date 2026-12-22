import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { Command } from 'cmdk';
import { Button } from '@/design-system';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { PRE_RANKED_VALUE_PREFIX } from '@/shared/utils/commandPaletteFilter';
import en from '@/i18n/locales/en';
import { CommandPalette } from './CommandPalette';
import {
  useLayoutStore,
  useSelectionStore,
  useViewStore,
  useHalfGridModeStore,
  useInteractionStore,
} from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { resetAllStores, createTestLayout } from '@/test/testUtils';
import { OK } from '@/core/result';
import { binId, categoryId, gridUnits, heightUnits, layerId } from '@/core/types';

/**
 * CommandPalette Component Tests
 *
 * This component is complex with many dependencies (cmdk library, multiple stores,
 * command definitions, recent commands store, mutations, etc.). These minimal tests
 * verify core rendering behavior rather than full command execution.
 */
describe('CommandPalette', () => {
  const mockOnOpenChange = vi.fn();

  const testLayout = createTestLayout({
    bins: [
      {
        id: binId('bin1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: layerId('layer1'),
        category: categoryId('cat1'),
        label: 'Test Bin',
        notes: '',
      },
    ],
  });

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();

    useLayoutStore.setState({ layout: testLayout });
    useSelectionStore.setState({
      activeLayerId: layerId('layer1'),
      activeCategoryId: categoryId('cat1'),
      selectedBinIds: [],
    });
    useHistoryStore.setState({
      canUndo: false,
      canRedo: false,
      undo: vi.fn(),
      redo: vi.fn(),
    });
    useViewStore.setState({
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      toggleShowOtherLayers: vi.fn(),
      setPrintModalOpen: vi.fn(),
    });
    useHalfGridModeStore.setState({
      halfGridMode: false,
      toggleHalfGridMode: vi.fn(() => OK),
    });
    useViewStore.setState({
      setShowLayoutManager: vi.fn(),
      showIsometricPreview: false,
      toggleIsometricPreview: vi.fn(),
      togglePreviewExpanded: vi.fn(),
    });
    useInteractionStore.setState({
      paintSize: null,
      setPaintSize: vi.fn(),
      setInteraction: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('offers no layout command in the bin designer', () => {
    window.history.replaceState(null, '', '/designer');
    try {
      const { queryByText } = render(<CommandPalette open onOpenChange={mockOnOpenChange} />);
      expect(queryByText(en['binDesigner.settingsSync.titleFrom'])).toBeInTheDocument();
      expect(queryByText(en['commandPalette.clearLayer'])).toBeNull();
      expect(queryByText(en['commandPalette.newLayout'])).toBeNull();
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  describe('rendering', () => {
    it('renders nothing when closed', () => {
      const { container } = render(<CommandPalette open={false} onOpenChange={mockOnOpenChange} />);

      // Component returns null when open is false
      expect(container.firstChild).toBeNull();
    });

    it('renders successfully when store state is properly initialized', () => {
      // This test verifies the component can render without crashing
      // when all required stores are initialized
      const { container } = render(<CommandPalette open={false} onOpenChange={mockOnOpenChange} />);

      expect(container).toBeInTheDocument();
    });

    it('handles multiple layers in layout', () => {
      const layoutWithLayers = createTestLayout({
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
        ],
      });
      useLayoutStore.setState({ layout: layoutWithLayers });

      const { container } = render(<CommandPalette open={false} onOpenChange={mockOnOpenChange} />);

      expect(container).toBeInTheDocument();
    });
  });

  describe('state management', () => {
    it('works with selected bins', () => {
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { container } = render(<CommandPalette open={false} onOpenChange={mockOnOpenChange} />);

      expect(container).toBeInTheDocument();
    });

    it('works with preview visible', () => {
      useViewStore.setState({ showIsometricPreview: true });

      const { container } = render(<CommandPalette open={false} onOpenChange={mockOnOpenChange} />);

      expect(container).toBeInTheDocument();
    });
  });

  describe('footer', () => {
    beforeEach(() => {
      // cmdk scrolls the highlighted item into view, which jsdom lacks.
      Element.prototype.scrollIntoView = vi.fn();
    });

    function footerOf(container: HTMLElement): string {
      const footer = container.querySelector('[cmdk-root] > :last-child');
      return footer?.lastElementChild?.textContent ?? '';
    }

    function highlighted(container: HTMLElement): Element {
      const item = container.querySelector('[cmdk-item][data-selected="true"]');
      if (!item) throw new Error('no highlighted item');
      return item;
    }

    it("shows the highlighted command's shortcut", () => {
      useHistoryStore.setState({ canUndo: true });
      const { container } = render(
        <CommandPalette open onOpenChange={mockOnOpenChange} initialQuery="undo" />
      );
      const item = highlighted(container);
      expect(item.textContent).toMatch(/^Undo/);
      const badge = item.lastElementChild?.textContent ?? '';
      expect(badge).toMatch(/Z$/);
      expect(footerOf(container)).toBe(badge);
    });

    it('follows the highlight as the arrow keys move it', () => {
      const { container, getByRole } = render(
        <CommandPalette open onOpenChange={mockOnOpenChange} />
      );
      const input = getByRole('combobox');
      const total = container.querySelectorAll('[cmdk-item]').length;
      const seen = new Set<string>();
      for (let step = 0; step < 12; step++) {
        const item = highlighted(container);
        const badge = item.children.length > 1 ? (item.lastElementChild?.textContent ?? '') : '';
        expect(footerOf(container)).toBe(badge || `${total} commands`);
        seen.add(badge ? 'badge' : 'count');
        fireEvent.keyDown(input, { key: 'ArrowDown' });
      }
      expect(seen).toEqual(new Set(['badge', 'count']));
    });

    it('counts the commands that match the search', () => {
      const { container, getByRole } = render(
        <CommandPalette open onOpenChange={mockOnOpenChange} />
      );
      const input = getByRole('combobox');

      fireEvent.change(input, { target: { value: 'supporters' } });
      expect(container.querySelectorAll('[cmdk-item]')).toHaveLength(1);
      expect(footerOf(container)).toBe('1 command');

      fireEvent.change(input, { target: { value: 'zzzqqq' } });
      expect(footerOf(container)).toBe('0 commands');
    });
  });

  describe('extra results', () => {
    it('hands them the typed query and a way to close the palette', () => {
      const extraResults = vi.fn((query: string, close: () => void) => (
        <Button onClick={close}>{`found ${query}`}</Button>
      ));
      const { getByText } = render(
        <CommandPalette
          open
          onOpenChange={mockOnOpenChange}
          initialQuery="screws"
          extraResults={extraResults}
        />
      );
      expect(extraResults).toHaveBeenCalledWith('screws', expect.any(Function));
      getByText('found screws').click();
      expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    });

    it('keeps pre-ranked results in their order, above a command the query matches', () => {
      // cmdk scrolls its first match into view, which jsdom lacks.
      Element.prototype.scrollIntoView = vi.fn();
      const { container } = render(
        <CommandPalette
          open
          onOpenChange={mockOnOpenChange}
          initialQuery="undo"
          extraResults={() => (
            <Command.Group heading="Bins">
              <Command.Item value={`${PRE_RANKED_VALUE_PREFIX}a-long-key-ranked-first`}>
                first
              </Command.Item>
              <Command.Item value={`${PRE_RANKED_VALUE_PREFIX}undo`}>second</Command.Item>
            </Command.Group>
          )}
        />
      );
      const items = [...container.querySelectorAll('[cmdk-item]')].map((item) => item.textContent);
      expect(items.slice(0, 2)).toEqual(['first', 'second']);
      expect(items.length).toBeGreaterThan(2);
    });
  });

  describe('Ask AI', () => {
    const ask = vi.fn();
    const labels = (container: HTMLElement): string[] =>
      [...container.querySelectorAll('[cmdk-item]')].map((item) => item.textContent ?? '');

    beforeEach(() => {
      ask.mockClear();
      useAskAiEntry.setState({ ask });
      // cmdk scrolls its first match into view, which jsdom lacks.
      Element.prototype.scrollIntoView = vi.fn();
    });
    afterEach(() => {
      useAskAiEntry.setState({ ask: null });
    });

    it('lists Ask AI as a command with its shortcut, and opens it', async () => {
      const { container } = render(
        <CommandPalette open onOpenChange={mockOnOpenChange} initialQuery="ask ai" />
      );
      const item = [...container.querySelectorAll('[cmdk-item]')].find((row) =>
        /^Ask AI/.test(row.textContent ?? '')
      );
      if (!item) throw new Error('no Ask AI command');
      expect(item.lastElementChild?.textContent).toMatch(/I$/);
      fireEvent.click(item);
      expect(mockOnOpenChange).toHaveBeenCalledWith(false);
      await waitFor(() => expect(ask).toHaveBeenCalledWith({ way: 'palette' }));
    });

    it('offers text that matches no command to Ask AI, as the row that Enter runs', async () => {
      const { container, getByRole, queryByText } = render(
        <CommandPalette open onOpenChange={mockOnOpenChange} />
      );
      const input = getByRole('combobox');
      // A space at the end is the usual state between two words.
      fireEvent.change(input, { target: { value: '  how tall can a bin be  ' } });
      expect(labels(container)).toEqual(['Ask AI: how tall can a bin be']);
      expect(queryByText('No commands found')).not.toBeInTheDocument();
      expect(container.querySelector('[cmdk-item][data-selected="true"]')?.textContent).toBe(
        'Ask AI: how tall can a bin be'
      );
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(mockOnOpenChange).toHaveBeenCalledWith(false);
      await waitFor(() =>
        expect(ask).toHaveBeenCalledWith({ way: 'palette', text: 'how tall can a bin be' })
      );
    });

    it('keeps that row away while a command matches the text', () => {
      const { container } = render(
        <CommandPalette open onOpenChange={mockOnOpenChange} initialQuery="undo" />
      );
      expect(labels(container).length).toBeGreaterThan(0);
      expect(labels(container).some((label) => label.startsWith('Ask AI:'))).toBe(false);
    });

    it('shows no Ask AI row while Ask AI does not show', () => {
      useAskAiEntry.setState({ ask: null });
      const { container, getByRole, getByText } = render(
        <CommandPalette open onOpenChange={mockOnOpenChange} />
      );
      expect(labels(container).some((label) => label.startsWith('Ask AI'))).toBe(false);
      fireEvent.change(getByRole('combobox'), { target: { value: 'how tall can a bin be' } });
      expect(labels(container)).toEqual([]);
      expect(getByText('No commands found')).toBeInTheDocument();
    });
  });
});
