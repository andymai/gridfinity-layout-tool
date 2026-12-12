import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BinPanelShell } from './BinPanelShell';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_UI_STATE } from '@/features/bin-designer/constants';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const pages = {
  shape: <div data-testid="page-shape" />,
  top: <div data-testid="page-top" />,
  interior: <div data-testid="page-interior" />,
  base: <div data-testid="page-base" />,
  text: <div data-testid="page-text" />,
  appearance: <div data-testid="page-appearance" />,
};

describe('BinPanelShell', () => {
  beforeEach(() => {
    localStorage.clear();
    useDesignerStore.setState({ ui: { ...DEFAULT_UI_STATE } });
  });

  it('shows one rail item per scroll group, in the scroll order', () => {
    render(<BinPanelShell frame="plain" pages={pages} />);
    const names = screen
      .getAllByRole('tab')
      .filter((tab) => !tab.hasAttribute('disabled'))
      .map((tab) => tab.getAttribute('aria-label'));
    expect(names).toEqual(
      ['shape', 'top', 'interior', 'base', 'text', 'appearance'].map(
        (g) => `binDesigner.group.${g}`
      )
    );
  });

  it('keeps every page mounted with only the active one visible', () => {
    render(<BinPanelShell frame="plain" pages={pages} />);
    expect(screen.getByTestId('page-shape')).toBeInTheDocument();
    expect(screen.getByTestId('page-appearance')).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toContainElement(screen.getByTestId('page-shape'));
  });

  it('persists the picked category', () => {
    render(<BinPanelShell frame="plain" pages={pages} />);
    fireEvent.click(screen.getByRole('tab', { name: 'binDesigner.group.top' }));
    expect(localStorage.getItem('gridfinity-designer-category-v1')).toBe('top');
    expect(useDesignerStore.getState().ui.activeCategory).toBe('top');
  });

  it('opens Top for a stored Lid page', () => {
    localStorage.setItem('gridfinity-designer-category-v1', 'lid');
    render(<BinPanelShell frame="plain" pages={pages} />);
    expect(useDesignerStore.getState().ui.activeCategory).toBe('top');
  });

  it('restores the persisted category on mount', () => {
    localStorage.setItem('gridfinity-designer-category-v1', 'base');
    render(<BinPanelShell frame="plain" pages={pages} />);
    expect(useDesignerStore.getState().ui.activeCategory).toBe('base');
  });

  it('opens the group that took over a stored legacy page', () => {
    localStorage.setItem('gridfinity-designer-category-v1', 'style');
    render(<BinPanelShell frame="plain" pages={pages} />);
    expect(useDesignerStore.getState().ui.activeCategory).toBe('appearance');
  });

  it('opens Appearance for a stored finishing page', () => {
    localStorage.setItem('gridfinity-designer-category-v1', 'finishing');
    render(<BinPanelShell frame="plain" pages={pages} />);
    expect(useDesignerStore.getState().ui.activeCategory).toBe('appearance');
  });

  it('ignores an invalid persisted category', () => {
    localStorage.setItem('gridfinity-designer-category-v1', 'bogus');
    render(<BinPanelShell frame="plain" pages={pages} />);
    expect(useDesignerStore.getState().ui.activeCategory).toBe('shape');
  });

  it('routes a help-jump deep link to the owning category', () => {
    render(<BinPanelShell frame="plain" pages={pages} />);
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner:finishing', { detail: { controlId: 'bd-colors' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('appearance');
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-handles' } })
    );
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner:appearance', {
        detail: { controlId: 'bd-wall-style' },
      })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('appearance');
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-handles' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('shape');
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner:lid', { detail: { controlId: 'bd-lid' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('top');
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-top-rim' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('top');
  });

  it('opens Text for floor text and typography on the text help surface', () => {
    render(<BinPanelShell frame="plain" pages={pages} />);
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner:text', { detail: { controlId: 'bd-floor-text' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('text');
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-colors' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('appearance');
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner:text', { detail: { controlId: 'bd-type' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('text');
  });

  it('opens Text for wall text and Appearance for the wall pattern', () => {
    render(<BinPanelShell frame="plain" pages={pages} />);
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-wall-text' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('text');
    window.dispatchEvent(
      new CustomEvent('help-jump:binDesigner', { detail: { controlId: 'bd-wall-style' } })
    );
    expect(useDesignerStore.getState().ui.activeCategory).toBe('appearance');
  });

  it('restores a stored Text page', () => {
    localStorage.setItem('gridfinity-designer-category-v1', 'text');
    render(<BinPanelShell frame="plain" pages={pages} />);
    expect(useDesignerStore.getState().ui.activeCategory).toBe('text');
  });

  it('wraps the page region when asked', () => {
    render(
      <BinPanelShell
        frame="plain"
        pages={pages}
        wrapPages={(node) => <div data-testid="lock">{node}</div>}
      />
    );
    expect(screen.getByTestId('lock')).toContainElement(screen.getByTestId('page-shape'));
  });
});
