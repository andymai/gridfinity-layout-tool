import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TypeSection } from './TypeSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { TEXT_PRESETS } from '@/features/bin-designer/types';
import type { TextMode } from '@/features/bin-designer/types';
import { useTypeMeasurer } from '@/shared/hooks/useTypeMeasurer';
import { loadTestTypeMeasurer } from '@/test/testTypeMeasurer';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/hooks/useTypeMeasurer', () => ({
  useTypeMeasurer: vi.fn(() => null),
}));

// The fold stays mounted while closed, but inert, so role queries cannot see it.
function fineTuning(): HTMLElement {
  const fold = document.querySelector<HTMLElement>('[role="region"][aria-label="Fine tuning"]');
  if (fold === null) throw new Error('Fine tuning is not rendered');
  return fold;
}

async function openFineTuning(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'Fine tuning' }));
}

function precedes(a: Element, b: Element): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe('TypeSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, textDefaults: TEXT_PRESETS.engineering },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('marks the preset the design is actually on', () => {
    render(<TypeSection />);
    expect(screen.getByRole('button', { name: /^Engineering/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('applies a preset when its card is picked', async () => {
    render(<TypeSection />);
    await userEvent.click(screen.getByRole('button', { name: /^Classic/ }));
    expect(useDesignerStore.getState().params.textDefaults).toEqual(TEXT_PRESETS.classic);
  });

  it('is headed Shared look and says which captions use it', () => {
    render(<TypeSection />);
    expect(screen.getByText('Shared look')).toBeInTheDocument();
    expect(screen.getByText(/without their own style use this look/)).toBeInTheDocument();
  });

  it('shows the presets, the preview, Finish and Text color in that order, outside Fine tuning', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        textDefaults: TEXT_PRESETS.engineering,
        surfaceText: { walls: { front: 'Bolts' } },
        featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true },
      },
    });
    render(<TypeSection />);
    const presets = screen.getByRole('group', { name: 'Shared look' });
    const preview = screen.getByRole('img', { name: 'Type preview' });
    const finish = screen.getByRole('radiogroup', { name: 'Finish' });
    const color = screen.getByRole('button', { name: /^Text color:/ });
    expect(precedes(presets, preview)).toBe(true);
    expect(precedes(preview, finish)).toBe(true);
    expect(precedes(finish, color)).toBe(true);
    for (const control of [presets, preview, finish, color]) {
      expect(fineTuning().contains(control)).toBe(false);
    }
  });

  it('explains the through-cut stencil font beside Finish, outside Fine tuning', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        textDefaults: { ...TEXT_PRESETS.engineering, mode: 'through-cut' },
      },
    });
    render(<TypeSection />);
    const note = screen.getByText(/Through-cut uses Allerta Stencil/);
    expect(fineTuning().contains(note)).toBe(false);
    expect(precedes(screen.getByRole('radiogroup', { name: 'Finish' }), note)).toBe(true);
  });

  it('keeps Fine tuning closed by default', () => {
    render(<TypeSection />);
    expect(screen.getByRole('button', { name: 'Fine tuning' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('holds typeface, case, size, the size toggles and position in Fine tuning', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        textDefaults: { ...TEXT_PRESETS.engineering, sizeMode: 'auto' },
      },
    });
    render(<TypeSection />);
    const fold = within(fineTuning());
    for (const name of ['Typeface', 'Case', 'Size']) {
      expect(fold.getAllByLabelText(name).length).toBeGreaterThan(0);
    }
    expect(fold.getByText('Snap sizes to a scale')).toBeInTheDocument();
    expect(fold.getByText('One size across all walls')).toBeInTheDocument();
    expect(fold.getByRole('radiogroup', { name: 'Position', hidden: true })).toBeInTheDocument();
  });

  it('keeps the existing fine controls in Fine tuning', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        textDefaults: { ...TEXT_PRESETS.engineering, cutProfile: 'drafted' },
      },
    });
    render(<TypeSection />);
    const fold = within(fineTuning());
    for (const name of [
      'Letter spacing',
      'Second line size',
      'Edge inset',
      'Relief depth',
      'Edge profile',
      'Bevel angle',
    ]) {
      expect(fold.getAllByLabelText(name).length).toBeGreaterThan(0);
    }
    expect(fold.getByText('Open spacing on small type')).toBeInTheDocument();
  });

  it('offers the nine-point anchor grid', async () => {
    render(<TypeSection />);
    await openFineTuning();
    // Scoped to the anchor's own group: the case and size-mode segmented
    // controls are radios too.
    const grid = screen.getByRole('radiogroup', { name: 'Position' });
    expect(within(grid).getAllByRole('radio')).toHaveLength(9);
  });

  it('shows the fixed-size control only in fixed mode', async () => {
    render(<TypeSection />);
    await openFineTuning();
    expect(screen.getByLabelText('Type size')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Fit to space' }));
    expect(screen.queryByLabelText('Type size')).toBeNull();
  });

  it('writes the finish to the shared text style', async () => {
    render(<TypeSection />);
    await userEvent.click(screen.getByRole('radio', { name: 'Emboss' }));
    expect(useDesignerStore.getState().params.textDefaults.mode).toBe('emboss');
  });

  it('stays quiet about stem width until the worker reports a problem', () => {
    render(<TypeSection />);
    expect(screen.queryByText(/thinner than a nozzle/)).toBeNull();
  });

  describe('characters the font cannot print', () => {
    beforeEach(() => {
      resetAllStores();
      vi.mocked(useTypeMeasurer).mockReturnValue(
        loadTestTypeMeasurer(['atkinson', 'allerta-stencil'])
      );
    });

    afterEach(() => {
      vi.mocked(useTypeMeasurer).mockReturnValue(null);
    });

    function setWall(front: string, mode: TextMode): void {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          textDefaults: { ...TEXT_PRESETS.engineering, font: 'atkinson', mode },
          surfaceText: { walls: { front } },
        },
      });
    }

    const warning = (): HTMLElement | null => screen.queryByText(/Allerta Stencil has no form/);

    it.each(['Ø8', 'Болти'])('names the characters of a through-cut %s', (text) => {
      setWall(text, 'through-cut');
      render(<TypeSection />);
      expect(warning()).toHaveTextContent(
        text === 'Ø8' ? 'Allerta Stencil has no form for Ø.' : 'Б О Л Т И'
      );
    });

    it('stays quiet for a through-cut 8', () => {
      setWall('8', 'through-cut');
      render(<TypeSection />);
      expect(warning()).toBeNull();
    });

    it('goes away when the finish changes to Engrave', async () => {
      setWall('Ø8', 'through-cut');
      render(<TypeSection />);
      expect(warning()).not.toBeNull();
      await userEvent.click(screen.getByRole('radio', { name: 'Engrave' }));
      expect(warning()).toBeNull();
    });

    it('goes away when the text changes to one the font has', () => {
      setWall('Ø8', 'through-cut');
      render(<TypeSection />);
      expect(warning()).not.toBeNull();
      act(() => {
        useDesignerStore.setState((s) => ({
          params: { ...s.params, surfaceText: { walls: { front: '8' } } },
        }));
      });
      expect(warning()).toBeNull();
    });
  });
});
