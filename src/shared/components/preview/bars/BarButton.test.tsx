import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BarForm } from './BarButton';
import { BarButton } from './BarButton';

const show = (form: BarForm, props: Partial<Parameters<typeof BarButton>[0]> = {}) =>
  render(<BarButton form={form} icon={<svg />} label="Cut view" onClick={vi.fn()} {...props} />);
const button = () => screen.getByRole('button', { name: 'Cut view' });

describe('BarButton', () => {
  it('keeps its name when there is no room for the label', () => {
    show('inline');
    expect(button()).toHaveTextContent('Cut view');
    expect(button()).not.toHaveAttribute('title');
  });

  it('shows the name as a tooltip then', () => {
    show('icon');
    expect(button()).not.toHaveTextContent('Cut view');
    expect(button()).toHaveAttribute('title', 'Cut view');
  });

  it('tells whether it is pressed and what it opens', () => {
    const onClick = vi.fn();
    show('stacked', {
      pressed: true,
      expanded: false,
      opensDialog: true,
      tooltip: 'Cut view (S)',
      onClick,
    });
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    expect(button()).toHaveAttribute('aria-expanded', 'false');
    expect(button()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button()).toHaveAttribute('title', 'Cut view (S)');
    fireEvent.click(button());
    expect(onClick).toHaveBeenCalledOnce();
  });
});
