import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PreviewTool } from './ToolBar';
import { ToolBar } from './ToolBar';

const measure = vi.fn();
const TOOLS: readonly PreviewTool[] = [
  { id: 'select', label: 'Select', icon: null, active: true, onPress: vi.fn() },
  { id: 'measure', label: 'Measure', icon: null, active: false, onPress: measure },
  { id: 'ask', label: 'Ask AI', icon: null, onPress: vi.fn() },
];
const bar = (children: React.ReactNode = null, givesWay = false) => (
  <ToolBar tools={TOOLS} isMobile={false} givesWay={givesWay}>
    {children}
  </ToolBar>
);
const button = (name: string) => screen.getByRole('button', { name });

describe('ToolBar', () => {
  it('marks the tool in use, and not a button that only opens something', () => {
    render(bar());
    expect(button('Select')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Measure')).toHaveAttribute('aria-pressed', 'false');
    expect(button('Ask AI')).not.toHaveAttribute('aria-pressed');
    fireEvent.click(button('Measure'));
    expect(measure).toHaveBeenCalledOnce();
  });

  it('gives its place to the bar of the tool, and takes the keyboard along', () => {
    const { rerender } = render(bar());
    button('Measure').focus();
    fireEvent.click(button('Measure'));
    rerender(bar(<button type="button">Done</button>));
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(button('Done')).toHaveFocus();
    fireEvent.click(button('Done'));
    rerender(bar());
    expect(button('Select')).toHaveFocus();
  });

  it('leaves the keyboard where it has gone since a press in the bar', () => {
    const page = (children: React.ReactNode) => (
      <>
        {bar(children)}
        <button type="button">Elsewhere</button>
      </>
    );
    const { rerender } = render(page(<button type="button">Clear</button>));
    fireEvent.click(button('Clear'));
    button('Elsewhere').focus();
    rerender(page(null));
    expect(button('Elsewhere')).toHaveFocus();
  });

  it('leaves the keyboard alone when a shortcut starts the tool', () => {
    const { rerender } = render(bar());
    rerender(bar(<button type="button">Done</button>));
    expect(document.body).toHaveFocus();
  });
});
