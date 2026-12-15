import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { FirstVisitChooser } from '@/features/bin-designer/components/DesignerPage/FirstVisitChooser';

const CHOICES = [
  ['A drawer layout', 'layout'],
  ['A custom bin', 'bin'],
  ['A baseplate', 'baseplate'],
  ['Pockets shaped to my tools', 'pockets'],
  ['Nothing yet, I want to explore', 'explore'],
] as const;

describe('FirstVisitChooser', () => {
  it('names the dialog by its title and lists the five choices in order', () => {
    render(<FirstVisitChooser onChoose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'What did you come here to make?' });
    expect(dialog).not.toHaveAttribute('aria-modal');
    const labels = within(dialog)
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter((text) => text !== '');
    expect(labels).toEqual(CHOICES.map(([label]) => label));
  });

  it('starts focus on the first choice', () => {
    render(<FirstVisitChooser onChoose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'A drawer layout' })).toHaveFocus();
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
