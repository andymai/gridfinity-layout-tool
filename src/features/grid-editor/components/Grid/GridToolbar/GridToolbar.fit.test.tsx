import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GridToolbar } from './GridToolbar';
import { useInteractionStore } from '@/core/store';
import { Button } from '@/design-system';
import { resetAllStores } from '@/test/testUtils';
import { heightUnits, layerId } from '@/core/types';
import type { Layer } from '@/core/types';
import type { GridZoomState } from '@/features/grid-editor/hooks/useGridZoom';

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  track3DPreview: vi.fn(),
  markFeatureUsed: vi.fn(),
}));

const room = { toolbar: 700 };

/** A browser's layout of the real toolbar: each group is as wide as the controls in it. */
function groupWidth(group: Element): number {
  const toolbar = group.parentElement;
  const wide = !toolbar?.hasAttribute('data-narrow');
  if (group !== toolbar?.firstElementChild) {
    const menu = group.querySelector('[aria-haspopup="menu"]')?.parentElement;
    const menuInFlow = menu && !menu.classList.contains('absolute') ? 44 : 0;
    return (wide ? 404 : 216) + menuInFlow;
  }
  const note = group.querySelector('[role="status"]') ? 400 : 0;
  const buttonText = Array.from(group.querySelectorAll('button')).reduce(
    (sum, button) => sum + (button.textContent ?? '').length * 7,
    0
  );
  return (wide ? 180 : 60) + buttonText + note;
}

const zoomState: GridZoomState = {
  zoom: 1,
  canZoomIn: true,
  canZoomOut: true,
  setZoom: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  fitToScreen: vi.fn(),
};

const layers: Layer[] = [
  { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
  { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
];

const toolbar = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-grid-toolbar]');
  if (!found) throw new Error('no toolbar');
  return found;
};

beforeEach(() => {
  resetAllStores();
  room.toolbar = 700;
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.hasAttribute('data-grid-toolbar') ? room.toolbar : 0;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const width = this.parentElement?.hasAttribute('data-grid-toolbar') ? groupWidth(this) : 0;
    return new DOMRect(0, 0, width, 0);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GridToolbar fit', () => {
  it('goes narrow while a keyboard mode note takes the room, and wide again when the mode ends', () => {
    render(<GridToolbar zoomState={zoomState} layers={layers} activeLayer={layers[0]} />);
    expect(toolbar()).not.toHaveAttribute('data-narrow');

    act(() => useInteractionStore.setState({ keyboardDragMode: true }));
    expect(toolbar()).toHaveAttribute('data-narrow');

    act(() => useInteractionStore.setState({ keyboardDragMode: false }));
    expect(toolbar()).not.toHaveAttribute('data-narrow');
  });

  it('goes narrow for a long layer name, and wide again for a short one', () => {
    const view = render(
      <GridToolbar zoomState={zoomState} layers={layers} activeLayer={layers[0]} />
    );
    const named = (name: string): void =>
      view.rerender(
        <GridToolbar zoomState={zoomState} layers={layers} activeLayer={{ ...layers[0], name }} />
      );

    named('The top drawer with a long name');
    expect(toolbar()).toHaveAttribute('data-narrow');

    named('Top');
    expect(toolbar()).not.toHaveAttribute('data-narrow');
  });

  describe('the Designs button from the slot', () => {
    const designsButton = (narrow: boolean): React.ReactElement => (
      <Button variant="ghost" aria-label={narrow ? 'Designs' : undefined}>
        {narrow ? '' : 'Designs'}
      </Button>
    );

    it('counts the width of its label in the wide layout', () => {
      room.toolbar = 680;
      const view = render(
        <GridToolbar zoomState={zoomState} layers={layers} activeLayer={layers[0]} />
      );
      expect(toolbar()).not.toHaveAttribute('data-narrow');

      view.rerender(
        <GridToolbar
          zoomState={zoomState}
          layers={layers}
          activeLayer={layers[0]}
          renderLeadingAction={designsButton}
        />
      );
      expect(toolbar()).toHaveAttribute('data-narrow');
      expect(screen.getByRole('button', { name: 'Designs' })).toHaveTextContent('');
    });

    it('shows its label when the toolbar has room for it', () => {
      room.toolbar = 720;
      render(
        <GridToolbar
          zoomState={zoomState}
          layers={layers}
          activeLayer={layers[0]}
          renderLeadingAction={designsButton}
        />
      );
      expect(toolbar()).not.toHaveAttribute('data-narrow');
      expect(screen.getByRole('button', { name: 'Designs' })).toHaveTextContent('Designs');
    });
  });

  describe('a measure of the wide layout while the toolbar is narrow', () => {
    const named = (name: string): React.ReactElement => (
      <GridToolbar zoomState={zoomState} layers={layers} activeLayer={{ ...layers[0], name }} />
    );

    it('keeps the open menu and the focus in it when the layer name changes', () => {
      room.toolbar = 600;
      const view = render(named('Layer 1'));
      fireEvent.click(toolbar().querySelector('[aria-haspopup="menu"]') as HTMLElement);
      const item = screen.getByRole('menuitemcheckbox');
      act(() => item.focus());

      view.rerender(named('Layer one, renamed by a peer'));

      expect(toolbar()).toHaveAttribute('data-narrow');
      expect(screen.getByRole('menuitemcheckbox')).toBe(item);
      expect(item).toHaveFocus();
    });

    it('keeps the focus on the menu button when the layer name changes', () => {
      room.toolbar = 600;
      const view = render(named('Layer 1'));
      const menu = toolbar().querySelector<HTMLElement>('[aria-haspopup="menu"]');
      act(() => menu?.focus());

      view.rerender(named('Layer one, renamed by a peer'));

      expect(toolbar().querySelector('[aria-haspopup="menu"]')).toBe(menu);
      expect(menu).toHaveFocus();
    });

    it('measures the wide layout without the width of the menu button', () => {
      room.toolbar = 640;
      const view = render(named('A layer name of thirty-two chars'));
      expect(toolbar()).toHaveAttribute('data-narrow');

      view.rerender(named('Top'));
      expect(toolbar()).not.toHaveAttribute('data-narrow');
      expect(toolbar().querySelector('[aria-haspopup="menu"]')).toBeNull();
    });

    it('closes the menu when the toolbar goes wide, so a later narrow layout shows it closed', () => {
      room.toolbar = 640;
      const view = render(named('A layer name of thirty-two chars'));
      fireEvent.click(toolbar().querySelector('[aria-haspopup="menu"]') as HTMLElement);
      expect(screen.getByRole('menu')).toBeInTheDocument();

      view.rerender(named('Top'));
      expect(toolbar()).not.toHaveAttribute('data-narrow');

      view.rerender(named('A layer name of thirty-two chars'));
      expect(toolbar()).toHaveAttribute('data-narrow');
      expect(screen.queryByRole('menu')).toBeNull();
      expect(toolbar().querySelector('[aria-haspopup="menu"]')).toHaveAttribute(
        'aria-expanded',
        'false'
      );
    });
  });
});
