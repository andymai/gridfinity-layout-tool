import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ModeTiles, type ModeTileOption } from './ModeTiles';

type Mode = 'standard' | 'spacer' | 'tray';

const OPTIONS: ModeTileOption<Mode>[] = [
  { value: 'standard', icon: null, label: 'Standard', caption: 'Feet, floor and walls' },
  {
    value: 'spacer',
    icon: null,
    label: 'Spacer',
    caption: 'An open riser',
    disabledReason: 'Blocked',
  },
  { value: 'tray', icon: null, label: 'Tray', caption: 'Sits on another bin' },
];

function renderTiles(value: Mode = 'standard') {
  const onChange = vi.fn();
  render(
    <ModeTiles ariaLabel="Body type" value={value} onChange={onChange} options={OPTIONS}>
      <div>Chosen controls</div>
    </ModeTiles>
  );
  return { onChange };
}

function stubWidths(
  element: Element | null,
  widths: { offsetWidth?: number; clientWidth?: number }
): void {
  if (!element) throw new Error('expected an element to stub');
  for (const [property, width] of Object.entries(widths)) {
    Object.defineProperty(element, property, { get: () => width, configurable: true });
  }
}

function renderMeasured(groupWidth: number, cellWidth: number, columns: 2 | 3 = 3) {
  const onChange = vi.fn();
  const ui = (cols: 2 | 3) => (
    <ModeTiles
      ariaLabel="Body type"
      value="standard"
      onChange={onChange}
      options={OPTIONS}
      columns={cols}
    />
  );
  const utils = render(ui(columns));
  const group = screen.getByRole('radiogroup');
  const measure = (width: number, cell: number, cols: 2 | 3): void => {
    const probe = group.querySelector('[data-measure]');
    if (!probe) throw new Error('probe not rendered');
    stubWidths(group, { offsetWidth: width, clientWidth: width });
    for (const child of Array.from(probe.children)) stubWidths(child, { offsetWidth: cell });
    utils.rerender(ui(cols));
  };
  measure(groupWidth, cellWidth, columns);
  return {
    group,
    onChange,
    rerender: (width: number, cell: number, cols: 2 | 3 = 3) => measure(width, cell, cols),
  };
}

describe('ModeTiles', () => {
  it('captions only the chosen mode, and shows its controls', () => {
    renderTiles('tray');
    expect(screen.getByRole('radio', { name: 'Tray' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Sits on another bin')).toBeInTheDocument();
    expect(screen.queryByText('Feet, floor and walls')).toBeNull();
    expect(screen.getByText('Chosen controls')).toBeInTheDocument();
  });

  it('keeps a blocked mode out of reach and says why', () => {
    const { onChange } = renderTiles();
    const spacer = screen.getByRole('radio', { name: 'Spacer' });
    expect((spacer as HTMLButtonElement).disabled).toBe(true);
    expect(spacer.getAttribute('title')).toBe('Blocked');
    expect(spacer.className).toContain('disabled:pointer-events-auto');
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('tray');
  });

  it('chooses a mode on click', () => {
    const { onChange } = renderTiles();
    fireEvent.click(screen.getByRole('radio', { name: 'Tray' }));
    expect(onChange).toHaveBeenCalledWith('tray');
  });

  it('says why the chosen mode is blocked, and holds its controls', () => {
    renderTiles('spacer');
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    expect(screen.queryByText('An open riser')).toBeNull();
    expect(screen.getByText('Chosen controls').closest('[inert]')).not.toBeNull();
  });

  it('keeps the ungated slot live when the chosen mode is blocked', () => {
    render(
      <ModeTiles
        ariaLabel="Body type"
        value="spacer"
        onChange={vi.fn()}
        options={OPTIONS}
        ungated={<button type="button">Leave this mode</button>}
      >
        <div>Chosen controls</div>
      </ModeTiles>
    );
    expect(screen.getByText('Chosen controls').closest('[inert]')).not.toBeNull();
    expect(screen.getByText('Leave this mode').closest('[inert]')).toBeNull();
  });

  it('puts the ungated slot after the chosen mode controls, so they follow the caption', () => {
    render(
      <ModeTiles
        ariaLabel="Body type"
        value="standard"
        onChange={vi.fn()}
        options={OPTIONS}
        ungated={<button type="button">Leave this mode</button>}
      >
        <div>Chosen controls</div>
      </ModeTiles>
    );
    const controls = screen.getByText('Chosen controls');
    const action = screen.getByText('Leave this mode');
    expect(
      controls.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('passes the tab stop on when the chosen mode is blocked', () => {
    const { onChange } = renderTiles('spacer');
    expect(screen.getByRole('radio', { name: 'Standard' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Tray' })).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('tray');
  });

  it('leaves the chosen mode alone when it is picked again', () => {
    const { onChange } = renderTiles('standard');
    fireEvent.click(screen.getByRole('radio', { name: 'Standard' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses fewer columns when a tile name does not fit', () => {
    const { group, rerender } = renderMeasured(200, 80);
    expect(group.className).toContain('grid-cols-2');
    expect(group.className).not.toContain('grid-cols-3');

    rerender(150, 80);
    expect(group.className).toContain('grid-cols-1');
    // One column: each tile sets its icon beside its name.
    expect(screen.getByRole('radio', { name: 'Tray' }).className).toContain('flex-row');

    rerender(1000, 40, 2);
    expect(group.className).toContain('grid-cols-2');
    expect(screen.getByRole('radio', { name: 'Tray' }).className).toContain('flex-col');
  });

  it('keeps arrow keys and the selected style after it drops columns', () => {
    const { group, onChange } = renderMeasured(150, 80);
    expect(group.className).toContain('grid-cols-1');
    expect(screen.getByRole('radio', { name: 'Standard' }).className).toContain('border-accent');
    fireEvent.keyDown(group, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith('tray');
  });

  it('shows the chosen mode tip beside its caption, but not while the mode is blocked', () => {
    const withTips = OPTIONS.map((option) => ({ ...option, tip: <span>{option.label} tip</span> }));
    const { rerender } = render(
      <ModeTiles ariaLabel="Body type" value="tray" onChange={vi.fn()} options={withTips} />
    );
    expect(screen.getByText('Sits on another bin').parentElement).toContainElement(
      screen.getByText('Tray tip')
    );
    expect(screen.queryByText('Standard tip')).toBeNull();

    rerender(
      <ModeTiles ariaLabel="Body type" value="spacer" onChange={vi.fn()} options={withTips} />
    );
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    expect(screen.queryByText('Spacer tip')).toBeNull();
  });
});
