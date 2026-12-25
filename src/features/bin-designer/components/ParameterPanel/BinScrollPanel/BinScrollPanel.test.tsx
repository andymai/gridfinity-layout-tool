import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { BinScrollPanel } from './BinScrollPanel';
import { useLabsStore } from '@/core/store/labs';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DESIGNER_SETTINGS } from '@/features/bin-designer/settingsManifest';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('BinScrollPanel', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('shows the six groups, top to bottom', () => {
    const { getAllByRole } = render(<BinScrollPanel frame="plain" />);
    const headers = getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
      .filter((name) => /^binDesigner\.group\.[a-z]+$/.test(name));
    expect(headers).toEqual(
      ['shape', 'top', 'interior', 'base', 'text', 'appearance'].map(
        (g) => `binDesigner.group.${g}`
      )
    );
  });

  it('ends every group with a link to its docs page', () => {
    const { container } = render(<BinScrollPanel frame="plain" />);
    const bands = Array.from(container.querySelectorAll('[data-variant="band"]'));
    for (const band of bands) {
      expect(band.querySelector('a[href^="/docs/designer/"]')).not.toBeNull();
    }
  });

  it('sets every group header as a band, apart from its sub-headers', () => {
    const { container } = render(<BinScrollPanel frame="plain" />);
    expect(container.querySelectorAll('[data-variant="band"]')).toHaveLength(6);
    expect(container.querySelectorAll('[data-variant="default"]')).toHaveLength(0);
  });

  it('reads down the part: dimensions first, then top, interior, base, text, appearance', () => {
    const { container } = render(<BinScrollPanel frame="plain" />);
    const targets = Array.from(container.querySelectorAll('[data-help-target]')).map((el) =>
      el.getAttribute('data-help-target')
    );
    const order = [
      'bd-dimensions',
      'bd-wall-cutouts',
      'bd-handles',
      'bd-pull-tab',
      'bd-top-rim',
      'bd-lid',
      'bd-interior',
      'bd-base',
      'bd-wall-text',
      'bd-floor-text',
      'bd-wall-style',
      'bd-colors',
    ];
    const positions = order.map((target) => targets.indexOf(target));
    expect(
      positions.every((p) => p >= 0),
      `present in ${targets.join()}`
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('shows print fit but keeps split out of the scroll until the bin overflows the bed', () => {
    const { container } = render(<BinScrollPanel frame="plain" />);
    expect(container.querySelector('[data-help-target="bd-print-fit"]')).not.toBeNull();
    expect(container.textContent).not.toContain('binDesigner.splitToFitBed');
  });

  it('hides typography until the design carries text', () => {
    const { container } = render(<BinScrollPanel frame="plain" />);
    expect(container.querySelector('[data-help-target="bd-type"]')).toBeNull();
  });

  it('opens the group that the settings manifest names for a help-jump target', () => {
    const { getByRole } = render(<BinScrollPanel frame="plain" />);
    const entry = DESIGNER_SETTINGS.find((e) => e.controlId === 'bd-floor-text');
    expect(entry?.group).toBe('text');
    const header = getByRole('button', { name: 'binDesigner.group.text' });
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    act(() => {
      window.dispatchEvent(
        new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-floor-text' } })
      );
    });
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens Text for a help jump to wall text', () => {
    const { getByRole } = render(<BinScrollPanel frame="plain" />);
    const header = getByRole('button', { name: 'binDesigner.group.text' });
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    act(() => {
      window.dispatchEvent(
        new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-wall-text' } })
      );
    });
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('sends an old physical-units link to Dimensions', () => {
    Element.prototype.scrollIntoView = vi.fn();
    const { getByRole, container } = render(<BinScrollPanel frame="plain" />);
    const header = getByRole('button', { name: 'binDesigner.group.shape' });
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    const jumps: string[] = [];
    const record = (e: Event) =>
      jumps.push((e as CustomEvent<{ controlId: string }>).detail.controlId);
    window.addEventListener('help-jump:binDesigner', record);
    act(() => {
      window.dispatchEvent(
        new CustomEvent('help-jump:binDesigner:finishing', {
          detail: { controlId: 'bd-physical-units' },
        })
      );
    });
    window.removeEventListener('help-jump:binDesigner', record);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(jumps).toContain('bd-dimensions');
    expect(container.querySelector('[data-help-target="bd-physical-units"]')).toBeNull();
  });

  it('opens Shape for a help jump to the handles', () => {
    const { getByRole } = render(<BinScrollPanel frame="plain" />);
    const header = getByRole('button', { name: 'binDesigner.group.shape' });
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    act(() => {
      window.dispatchEvent(
        new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-handles' } })
      );
    });
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens Top for a help jump on the lid surface', () => {
    const { getByRole } = render(<BinScrollPanel frame="plain" />);
    const header = getByRole('button', { name: 'binDesigner.group.top' });
    fireEvent.click(header);
    act(() => {
      window.dispatchEvent(
        new CustomEvent('help-jump:binDesigner:lid', { detail: { controlId: 'bd-lid' } })
      );
    });
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens Text for a help jump on the text surface', () => {
    const { getByRole } = render(<BinScrollPanel frame="plain" />);
    const header = getByRole('button', { name: 'binDesigner.group.text' });
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    act(() => {
      window.dispatchEvent(
        new CustomEvent('help-jump:binDesigner:text', { detail: { controlId: 'bd-floor-text' } })
      );
    });
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows typography once the design carries text', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
      },
    });
    const { container } = render(<BinScrollPanel frame="plain" />);
    expect(container.querySelector('[data-help-target="bd-type"]')).not.toBeNull();
  });

  it('says which section the mouse rests on once parts can be selected', async () => {
    const pointed = () => useDesignerStore.getState().ui.pointedSettings;
    const { container } = render(<BinScrollPanel frame="plain" />);
    const walls = container.querySelector('[data-help-target="bd-walls"]');
    if (!walls) throw new Error('no walls');
    fireEvent.pointerOver(walls, { pointerType: 'mouse' });
    await new Promise((done) => setTimeout(done, 150));
    expect(pointed()).toEqual([]);
    act(() => useLabsStore.getState().enableFeature('model_editing'));
    fireEvent.pointerOver(walls, { pointerType: 'mouse' });
    await waitFor(() => expect(pointed()).toEqual(['bd-walls']));
  });

  describe('with one section open at a time', () => {
    const headings = (container: HTMLElement) =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('h2 button'));
    const open = (container: HTMLElement) =>
      headings(container)
        .filter((h) => h.getAttribute('aria-expanded') === 'true')
        .map((h) => h.textContent);

    it('starts with the shape, and folds the open section for another one', () => {
      const { container } = render(<BinScrollPanel frame="plain" oneAtATime />);
      expect(open(container)).toEqual(['binDesigner.group.shape']);
      fireEvent.click(headings(container)[3]);
      expect(open(container)).toEqual(['binDesigner.group.base']);
      fireEvent.click(headings(container)[3]);
      expect(open(container)).toEqual([]);
    });

    it('goes to the section of a help jump', () => {
      const { container } = render(<BinScrollPanel frame="plain" oneAtATime />);
      act(() => {
        window.dispatchEvent(
          new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-floor-text' } })
        );
      });
      expect(open(container)).toEqual(['binDesigner.group.text']);
    });

    it('is on Interior after a phone scan, where the question about the tool waits', () => {
      const { container } = render(<BinScrollPanel frame="plain" oneAtATime />);
      act(() => useDesignerStore.getState().openPhoneScan('whats_new'));
      expect(open(container)).toEqual(['binDesigner.group.interior']);
    });

    it('comes back to the same section after the cutout editor had its place', () => {
      const first = render(<BinScrollPanel frame="plain" oneAtATime />);
      fireEvent.click(headings(first.container)[2]);
      first.unmount();
      const { container } = render(<BinScrollPanel frame="plain" oneAtATime />);
      expect(open(container)).toEqual(['binDesigner.group.interior']);
    });

    it('leaves the sections of the other view as they were', () => {
      const { container, rerender } = render(<BinScrollPanel frame="plain" />);
      fireEvent.click(headings(container)[3]);
      rerender(<BinScrollPanel frame="plain" oneAtATime />);
      fireEvent.click(headings(container)[0]);
      expect(open(container)).toEqual([]);
      rerender(<BinScrollPanel frame="plain" />);
      expect(open(container)).toHaveLength(5);
      expect(headings(container)[0]).toHaveAttribute('aria-expanded', 'true');
    });
  });

  it('locks what the sections hold, and leaves the headings and their docs links free', () => {
    const { container } = render(
      <BinScrollPanel frame="plain" oneAtATime lockNote={<p>From the parent</p>} />
    );
    const width = container.querySelector('[data-help-target="bd-dimensions"]');
    expect(width?.closest('.opacity-55')).toHaveAttribute('inert');
    const interior = container.querySelectorAll<HTMLButtonElement>('h2 button')[2];
    expect(interior.closest('[inert]')).toBeNull();
    fireEvent.click(interior);
    expect(interior).toHaveAttribute('aria-expanded', 'true');
    const docs = container.querySelector('a[href="/docs/designer/compartments"]');
    expect(docs).not.toBeNull();
    expect(docs?.closest('[inert]')).toBeNull();
  });
});
