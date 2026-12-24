import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { FirstVisitChooser } from '@/features/bin-designer/components/DesignerPage/FirstVisitChooser';

const CHOICES = [
  ['A drawer layout', 'layout'],
  ['A custom bin', 'bin'],
  ['A baseplate', 'baseplate'],
  ['Nothing yet, I want to explore', 'explore'],
] as const;

describe('FirstVisitChooser', () => {
  it('names the dialog by its title and lists the four choices in order', () => {
    render(<FirstVisitChooser onChoose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'What did you come here to make?' });
    expect(dialog).not.toHaveAttribute('aria-modal');
    const labels = within(dialog)
      .getAllByRole('button')
      .filter((b) => b.textContent !== '')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(labels).toEqual(CHOICES.map(([label]) => label));
  });

  it('says under the custom bin that tool pockets belong to it', () => {
    render(<FirstVisitChooser onChoose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'A custom bin' })).toHaveAccessibleDescription(
      'Dividers, labels, or tool-shaped pockets'
    );
    expect(screen.getByRole('button', { name: 'A baseplate' })).not.toHaveAccessibleDescription();
  });

  it('starts focus on the first choice', () => {
    render(<FirstVisitChooser onChoose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'A drawer layout' })).toHaveFocus();
  });

  function Host({ open }: { readonly open: boolean }) {
    return (
      <>
        <button type="button">Before</button>
        <button type="button">Elsewhere</button>
        {open && <FirstVisitChooser onChoose={vi.fn()} />}
      </>
    );
  }

  it('gives focus back to the element focused before it opened when it closes', () => {
    const { rerender } = render(<Host open={false} />);
    screen.getByRole('button', { name: 'Before' }).focus();
    rerender(<Host open />);
    expect(screen.getByRole('button', { name: 'A drawer layout' })).toHaveFocus();
    rerender(<Host open={false} />);
    expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();
  });

  it('leaves focus alone when it moved outside the card before closing', () => {
    const { rerender } = render(<Host open={false} />);
    screen.getByRole('button', { name: 'Before' }).focus();
    rerender(<Host open />);
    screen.getByRole('button', { name: 'Elsewhere' }).focus();
    rerender(<Host open={false} />);
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
  });

  it.each(CHOICES)('"%s" chooses %s', (label, value) => {
    const onChoose = vi.fn();
    render(<FirstVisitChooser onChoose={onChoose} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith(value);
  });

  it('the close button dismisses', () => {
    const onChoose = vi.fn();
    render(<FirstVisitChooser onChoose={onChoose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('dismissed');
  });

  it('Escape dismisses', () => {
    const onChoose = vi.fn();
    render(<FirstVisitChooser onChoose={onChoose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('dismissed');
  });
});
