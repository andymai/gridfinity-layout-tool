import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { PreviewControls } from './PreviewControls';

describe('PreviewControls', () => {
  const defaultProps = {
    wireframe: false,
    xray: false,
    projection: 'perspective' as const,
    previewColor: '#d4d8dc',
    activePreset: null as 'front' | 'side' | 'top' | 'isometric' | null,
    onWireframeToggle: vi.fn(),
    onXrayToggle: vi.fn(),
    cutOn: false,
    cutPanelOpen: false,
    onCutPress: vi.fn(),
    onProjectionToggle: vi.fn(),
    onColorChange: vi.fn(),
    onCameraPreset: vi.fn(),
    onResetView: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<PreviewControls {...defaultProps} />);
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
  });

  it('renders camera preset buttons', () => {
    render(<PreviewControls {...defaultProps} />);
    expect(screen.getAllByLabelText(/Front camera view/).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/Side camera view/).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/Top camera view/).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/Iso camera view/).length).toBeGreaterThan(0);
  });

  it('calls onCameraPreset when preset button clicked', () => {
    render(<PreviewControls {...defaultProps} />);
    const frontButtons = screen.getAllByLabelText(/Front camera view/);
    fireEvent.click(frontButtons[0]);
    expect(defaultProps.onCameraPreset).toHaveBeenCalledWith('front');
  });

  it('calls onResetView when reset button clicked', () => {
    render(<PreviewControls {...defaultProps} />);
    const resetButtons = screen.getAllByLabelText(/Reset camera view/);
    fireEvent.click(resetButtons[0]);
    expect(defaultProps.onResetView).toHaveBeenCalled();
  });

  it('opens the cut view, and says whether it is on and its settings are open', () => {
    const { rerender } = render(<PreviewControls {...defaultProps} />);
    const [button] = screen.getAllByRole('button', { name: 'Cut view' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);
    expect(defaultProps.onCutPress).toHaveBeenCalledOnce();
    rerender(<PreviewControls {...defaultProps} cutOn cutPanelOpen />);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('calls onWireframeToggle when wireframe button clicked', () => {
    render(<PreviewControls {...defaultProps} />);
    const wireframeButtons = screen.getAllByLabelText(/Toggle wireframe/);
    fireEvent.click(wireframeButtons[0]);
    expect(defaultProps.onWireframeToggle).toHaveBeenCalled();
  });

  it('shows active state for wireframe when enabled', () => {
    render(<PreviewControls {...defaultProps} wireframe={true} />);
    const wireframeButtons = screen.getAllByLabelText(/Toggle wireframe/);
    expect(wireframeButtons[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows active state for camera preset', () => {
    render(<PreviewControls {...defaultProps} activePreset="front" />);
    const frontButtons = screen.getAllByLabelText(/Front camera view/);
    expect(frontButtons[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens color picker when color button clicked', () => {
    render(<PreviewControls {...defaultProps} />);
    const colorButtons = screen.getAllByLabelText(/Change preview color/);
    fireEvent.click(colorButtons[0]);
    expect(screen.getAllByRole('listbox').length).toBeGreaterThan(0);
  });

  describe('at each window width', () => {
    const originalWidth = window.innerWidth;
    const setWindowWidth = (value: number) =>
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });
    afterEach(() => setWindowWidth(originalWidth));

    it('closes the color list on an outside click on a tablet', () => {
      setWindowWidth(800);
      render(<PreviewControls {...defaultProps} />);
      fireEvent.click(screen.getAllByLabelText(/Change preview color/)[0]);
      expect(screen.queryAllByRole('listbox')).not.toHaveLength(0);
      fireEvent.mouseDown(document.body);
      expect(screen.queryAllByRole('listbox')).toHaveLength(0);
    });

    it.each([1200, 800, 600])('shows exactly one toolbar at %i px', (width) => {
      setWindowWidth(width);
      render(<PreviewControls {...defaultProps} />);
      const toolbars = screen
        .getAllByLabelText(/Reset camera view/)
        .map((button) => button.closest('.absolute'));
      expect(toolbars.filter((bar) => !bar?.classList.contains('hidden'))).toHaveLength(1);
      expect(toolbars.filter((bar) => bar?.className.includes('md:'))).toHaveLength(0);
    });
  });

  it('closes color picker on outside click', () => {
    render(<PreviewControls {...defaultProps} />);
    const colorButtons = screen.getAllByLabelText(/Change preview color/);
    fireEvent.click(colorButtons[0]);
    expect(screen.getAllByRole('listbox').length).toBeGreaterThan(0);

    fireEvent.mouseDown(document.body);
    expect(screen.queryAllByRole('listbox').length).toBe(0);
  });

  describe('preview background', () => {
    afterEach(() => {
      act(() => useSettingsStore.getState().resetSettingKeys(['previewBackground']));
    });

    it('keeps the popover open after a background pick', () => {
      render(<PreviewControls {...defaultProps} />);
      fireEvent.click(screen.getAllByLabelText(/Change preview color/)[0]);
      fireEvent.click(screen.getAllByRole('option', { name: 'White color' })[0]);
      expect(useSettingsStore.getState().settings.previewBackground).toBe('#ffffff');
      expect(screen.getAllByRole('listbox', { name: 'Background colors' }).length).toBeGreaterThan(
        0
      );
    });

    it('offers only the background while multi-color is on', () => {
      render(<PreviewControls {...defaultProps} backgroundOnly />);
      expect(screen.queryAllByLabelText(/Change preview color/)).toHaveLength(0);
      fireEvent.click(screen.getAllByRole('button', { name: 'Background' })[0]);
      expect(screen.getAllByRole('listbox', { name: 'Background colors' }).length).toBeGreaterThan(
        0
      );
      expect(screen.queryAllByRole('listbox', { name: /preview color options/i })).toHaveLength(0);
    });
  });

  it('hides color picker button when hideColorPicker is true', () => {
    render(<PreviewControls {...defaultProps} hideColorPicker />);
    expect(screen.queryAllByLabelText(/Change preview color/).length).toBe(0);
  });

  describe('labels follow the preview width, not the window', () => {
    /** Lays the bar out: its own width with the labels showing, in a preview of `room`. */
    function layOut(room: number, labelled: number): void {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element
      ) {
        const isFrame = this.classList.contains('inset-x-2');
        const iconsOnly = this.querySelector('span.hidden') !== null;
        const width = isFrame ? room : iconsOnly ? 300 : labelled;
        return new DOMRect(isFrame ? 0 : room - width, 0, width, 28);
      });
    }

    afterEach(() => vi.restoreAllMocks());

    it('shows the labels where they fit', () => {
      layOut(900, 825);
      render(<PreviewControls {...defaultProps} />);
      expect(screen.getByText('Wire')).not.toHaveClass('hidden');
    });

    it('is icons with names where they do not, as in a longer language', () => {
      layOut(900, 981);
      render(<PreviewControls {...defaultProps} />);
      expect(screen.getByText('Wire')).toHaveClass('hidden');
      expect(screen.getAllByRole('button', { name: 'Cut view' }).length).toBeGreaterThan(0);
    });

    it('keeps the split buttons named when their text hides', () => {
      render(
        <PreviewControls
          {...defaultProps}
          needsSplit
          splitViewMode="assembled"
          onSplitViewModeChange={vi.fn()}
        />
      );
      const assembled = screen.getAllByRole('button', { name: 'Assembled' });
      expect(assembled.some((b) => b.getAttribute('aria-label') === 'Assembled')).toBe(true);
    });
  });

  it('shows color picker button when hideColorPicker is false', () => {
    render(<PreviewControls {...defaultProps} hideColorPicker={false} />);
    expect(screen.getAllByLabelText(/Change preview color/).length).toBeGreaterThan(0);
  });
});
