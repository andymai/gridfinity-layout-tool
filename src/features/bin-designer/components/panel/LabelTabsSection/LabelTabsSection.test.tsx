import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { LabelTabsSection } from './LabelTabsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import en from '@/i18n/locales/en';

describe('LabelTabsSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        // Tabs must be enabled for the engraved-text subsection to render.
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
      },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('renders label tabs toggle', () => {
    render(<LabelTabsSection />);
    expect(screen.getByText('Label tabs')).toBeInTheDocument();
  });

  it('renders one engraved-text input per compartment', () => {
    render(<LabelTabsSection />);
    // The list leads the section and is always expanded — the text IS the
    // content, so it is never behind a disclosure.
    expect(screen.getByLabelText('Engraved text for compartment 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Engraved text for compartment 2')).toBeInTheDocument();
  });

  it('commits typed text to the store on blur (deferred commit)', () => {
    render(<LabelTabsSection />);
    const input = screen.getByLabelText('Engraved text for compartment 1');
    // Typing alone must NOT commit — that would regenerate the bin per keystroke.
    fireEvent.change(input, { target: { value: 'SCREWS' } });
    expect(useDesignerStore.getState().params.compartments.compartmentTexts).toBeUndefined();
    // Blur flushes the pending value to the store.
    fireEvent.blur(input);
    expect(useDesignerStore.getState().params.compartments.compartmentTexts).toEqual(['SCREWS']);
  });

  it('keeps the tab switch on a sole compartment whose tab is off, so it can come back', () => {
    useDesignerStore.setState((s) => ({
      params: {
        ...s.params,
        compartments: {
          ...s.params.compartments,
          cols: 1,
          rows: 1,
          cells: [0],
          labelTabsOff: [true],
        },
      },
    }));
    render(<LabelTabsSection />);
    const toggle = screen.getByRole('button', { name: /Label tab on compartment/ });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(useDesignerStore.getState().params.compartments.labelTabsOff).toBeUndefined();
  });

  it('shows no tab switch on a sole compartment that keeps its tab', () => {
    useDesignerStore.setState((s) => ({
      params: {
        ...s.params,
        compartments: { ...s.params.compartments, cols: 1, rows: 1, cells: [0] },
      },
    }));
    render(<LabelTabsSection />);
    expect(screen.queryByRole('button', { name: /Label tab on compartment/ })).toBeNull();
  });

  it('names the tab height when the shelf sits above the ceiling', () => {
    useDesignerStore.setState((s) => ({
      params: { ...s.params, label: { ...s.params.label, edges: 'back', depth: 10, height: 15.8 } },
    }));
    const shown = (text: string): number =>
      screen.queryAllByText(text).filter((el) => !el.closest('[aria-hidden="true"]')).length;
    render(<LabelTabsSection />);
    expect(shown(en['binDesigner.tabTooHighWarning'])).toBe(1);
    expect(shown(en['binDesigner.tabBothCollisionWarning'])).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /Tab shape/, expanded: false }));
    expect(shown(en['binDesigner.tabTooHighWarning'])).toBe(1);
  });

  it('marks the active option of the support picker as checked', () => {
    render(<LabelTabsSection />);
    // Support lives inside the collapsed "Tab shape & size" group.
    fireEvent.click(screen.getByRole('button', { name: /Tab shape/ }));
    // Default support is 'bracket'.
    expect(screen.getByRole('radio', { name: 'Bracket', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Solid', checked: false })).toBeInTheDocument();
  });

  it('shows the plate export for swappable labels without opening Plate fit', () => {
    useDesignerStore.setState((s) => ({
      params: {
        ...s.params,
        label: { ...s.params.label, enabled: true, mode: 'socket', depth: 14 },
      },
    }));
    render(<LabelTabsSection />);

    expect(screen.getByRole('button', { name: 'Export plates' })).toBeInTheDocument();
  });

  it('offers the removal hole on click-in sockets only, and stores it only when on', () => {
    useDesignerStore.setState((s) => ({
      params: {
        ...s.params,
        label: { ...s.params.label, enabled: true, mode: 'socket', depth: 14 },
      },
    }));
    render(<LabelTabsSection />);
    fireEvent.click(screen.getByRole('button', { name: /Plate fit/ }));

    const hole = screen.getByRole('switch', { name: 'Removal hole' });
    expect(hole).not.toBeChecked();
    fireEvent.click(hole);
    expect(useDesignerStore.getState().params.label.removalHole).toBe(true);
    fireEvent.click(hole);
    expect(useDesignerStore.getState().params.label.removalHole).toBeUndefined();

    fireEvent.click(screen.getByRole('radio', { name: 'Slide-in' }));
    expect(screen.queryByRole('switch', { name: 'Removal hole' })).not.toBeInTheDocument();
  });

  it('plate fit offset steps and displays in 0.05 increments', () => {
    useDesignerStore.setState((s) => ({
      params: {
        ...s.params,
        label: { ...s.params.label, enabled: true, mode: 'socket', depth: 14 },
      },
    }));
    render(<LabelTabsSection />);
    // Per-printer calibration, not a per-label choice — it folds into the
    // collapsed "Plate fit" group alongside socket style and the fit sample.
    fireEvent.click(screen.getByRole('button', { name: /Plate fit/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Increase Plate fit offset' }));
    expect(useDesignerStore.getState().params.label.plateFitOffset).toBeCloseTo(0.05);
    // Regression: the input rendered at 1 decimal, so a 0.05 store value
    // displayed as "0.1" and the control looked stuck between steps.
    expect(screen.getByLabelText('Plate fit offset')).toHaveValue(0.05);

    fireEvent.click(screen.getByRole('button', { name: 'Increase Plate fit offset' }));
    expect(useDesignerStore.getState().params.label.plateFitOffset).toBeCloseTo(0.1);
    expect(screen.getByLabelText('Plate fit offset')).toHaveValue(0.1);
  });

  it('marks the active option of the alignment picker as checked when it is visible', () => {
    // Alignment is hidden at full width; shrink the tab so the picker renders.
    useDesignerStore.setState((s) => ({
      params: { ...s.params, label: { ...s.params.label, width: 50, alignment: 'center' } },
    }));
    render(<LabelTabsSection />);
    // Alignment answers "where does the label go", so it lives under Placement
    // alongside edges rather than with the tab's dimensions.
    fireEvent.click(screen.getByRole('button', { name: /Placement/ }));
    expect(screen.getByRole('radio', { name: 'Center', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Left', checked: false })).toBeInTheDocument();
  });

  describe('the pickers', () => {
    // An edit and its undo, so that a stray write would clear the redo.
    const startWith = (label: Partial<BinParams['label']>) => {
      useDesignerStore.setState((s) => ({
        params: { ...s.params, label: { ...s.params.label, ...label } },
        history: { past: [], future: [] },
      }));
      useDesignerStore.getState().updateLabel({ depth: 20 });
      useDesignerStore.getState().undo();
      render(<LabelTabsSection />);
    };
    const written = () => {
      const { history, generation, params } = useDesignerStore.getState();
      return {
        past: history.past.length,
        future: history.future.length,
        epoch: generation.epoch,
        label: params.label,
      };
    };

    it.each([
      { picker: 'Socket style', start: { mode: 'socket', depth: 14 }, active: 'Click-in' },
      { picker: 'Tab edges', start: {}, active: 'Back', fold: /Placement/ },
      { picker: 'Tab edges', start: { edges: 'both' }, active: 'Both', fold: /Placement/ },
      {
        picker: 'Tab alignment',
        start: { width: 50, alignment: 'center' },
        active: 'Center',
        fold: /Placement/,
      },
    ] as const)('$picker: a click on $active, which is on, writes nothing', (row) => {
      startWith(row.start);
      if ('fold' in row) fireEvent.click(screen.getByRole('button', { name: row.fold }));
      const before = written();
      expect(before.future).toBe(1);

      const group = within(screen.getByRole('radiogroup', { name: row.picker }));
      fireEvent.click(group.getByRole('radio', { name: row.active, checked: true }));

      expect(written()).toEqual(before);
    });

    it.each([
      {
        picker: 'Socket style',
        start: { mode: 'socket', depth: 14 },
        pick: 'Slide-in',
        stored: { socketStyle: 'slideChannel' },
      },
      {
        picker: 'Socket style',
        start: { mode: 'socket', depth: 14, socketStyle: 'slideChannel' },
        pick: 'Click-in',
        stored: { socketStyle: undefined },
      },
      {
        picker: 'Tab edges',
        start: {},
        pick: 'Front',
        stored: { edges: 'front' },
        fold: /Placement/,
      },
      {
        picker: 'Tab alignment',
        start: { width: 50, alignment: 'center' },
        pick: 'Right',
        stored: { alignment: 'right' },
        fold: /Placement/,
      },
    ] as const)('$picker: a click on $pick writes it once', (row) => {
      startWith(row.start);
      if ('fold' in row) fireEvent.click(screen.getByRole('button', { name: row.fold }));
      const before = written();

      const group = within(screen.getByRole('radiogroup', { name: row.picker }));
      fireEvent.click(group.getByRole('radio', { name: row.pick, checked: false }));

      expect(written()).toEqual({
        past: before.past + 1,
        future: 0,
        epoch: before.epoch + 1,
        label: { ...before.label, ...row.stored },
      });
      expect(group.getByRole('radio', { name: row.pick, checked: true })).toBeInTheDocument();
    });
  });

  it('keeps only Label size and the shared look link under Tab text', () => {
    useDesignerStore.setState((s) => ({
      params: {
        ...s.params,
        compartments: { ...s.params.compartments, compartmentTexts: ['Bolts', ''] },
        featureColors: { ...s.params.featureColors, enabled: true },
      },
    }));
    render(<LabelTabsSection />);
    fireEvent.click(screen.getByRole('button', { name: /Tab text/, expanded: false }));

    expect(screen.getByText('Label size')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open shared look' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Through-cut' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Emboss' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Text depth')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Font')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Text color/ })).not.toBeInTheDocument();
  });

  it('plays a clip of the feature from the dot beside its toggle', () => {
    render(<LabelTabsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Label tabs' }));
    expect(screen.getByText(en['binDesigner.featureTip.labelTabs'])).toBeInTheDocument();
  });

  it('plays a clip of swappable plates beside the label style, with the socket note in the card', () => {
    render(<LabelTabsSection />);
    expect(screen.queryByText(en['binDesigner.tabMode.socketHint'])).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Watch a clip: Swappable label' }));
    expect(screen.getByText(en['binDesigner.featureTip.labelPlates'])).toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.tabMode.socketHint'])).toBeInTheDocument();
  });
});
