import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DockSlot } from './DockSlot';

function Row({ name, dock }: { readonly name: string; readonly dock: HTMLElement }) {
  return (
    <div data-testid={name}>
      <DockSlot dock={dock} side={false} />
    </div>
  );
}
const Other = (props: { readonly name: string; readonly dock: HTMLElement }) => <Row {...props} />;

describe('DockSlot', () => {
  it('moves the one panel element between pages, and keeps its scroll offset', () => {
    const dock = document.createElement('div');
    const scroller = document.createElement('div');
    scroller.dataset.keepScroll = '';
    dock.append(scroller);
    const { rerender } = render(<Row name="layout" dock={dock} />);
    expect(screen.getByTestId('layout')).toContainElement(dock);
    scroller.scrollTop = 120;
    rerender(<Other name="bins" dock={dock} />);
    expect(screen.getByTestId('bins')).toContainElement(dock);
    expect(scroller.dataset.scrollTop).toBe('120');
  });
});
