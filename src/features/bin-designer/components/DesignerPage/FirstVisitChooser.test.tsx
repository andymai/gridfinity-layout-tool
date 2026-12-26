import { useState } from 'react';
import { describe, it, expect, onTestFinished, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Dialog } from '@/design-system';
import { LanguageSelector } from '@/shared/components/LanguageSelector';
import { FirstVisitChooser } from '@/features/bin-designer/components/DesignerPage/FirstVisitChooser';
import { CutPanel } from '@/shared/components/preview/cutView/CutPanel/CutPanel';
import type { CutPlacement } from '@/shared/components/preview/cutView/cutPlacement';
import { cutPlane } from '@/shared/components/preview/cutView/cutPlacement';
import type { ResolvedCut } from '@/shared/components/preview/cutView/useCut';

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

  it('Escape closes a dialog that is open over the card, and only that dialog', () => {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    render(
      <>
        <FirstVisitChooser onChoose={onChoose} />
        <Dialog.Root open onClose={onClose} aria-label="Designs">
          <button type="button">A design</button>
        </Dialog.Root>
      </>
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'A design' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('leaves Escape to the open Cut view panel, then takes the next one', () => {
    const onChoose = vi.fn();
    const placement: CutPlacement = { axis: 'y', offsetMm: null, flipped: false };
    const cut: ResolvedCut = {
      placement,
      offsetMm: 21,
      centerMm: 21,
      range: { min: 0, max: 42 },
      plane: cutPlane(placement, { min: [-21, -21, 0], max: [21, 21, 35] }, 21),
    };
    function Preview() {
      const [cutOpen, setCutOpen] = useState(true);
      return (
        <>
          <FirstVisitChooser onChoose={onChoose} />
          {cutOpen && (
            <CutPanel
              cut={cut}
              onChange={vi.fn()}
              onTurnOff={vi.fn()}
              onDone={() => setCutOpen(false)}
            />
          )}
        </>
      );
    }
    render(<Preview />);

    fireEvent.keyDown(screen.getByRole('button', { name: 'Done' }), { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
    expect(onChoose).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('dismissed');
  });

  it('leaves Escape to the open language menu, then takes the next one', () => {
    const onChoose = vi.fn();
    render(
      <>
        <FirstVisitChooser onChoose={onChoose} />
        <LanguageSelector />
      </>
    );
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChoose).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('dismissed');
  });

  it('leaves Escape to a tool on the window that opened after it, on every press', () => {
    const onChoose = vi.fn();
    render(<FirstVisitChooser onChoose={onChoose} />);
    let steps = 2;
    const tool = (e: KeyboardEvent) => {
      if (steps === 0 || e.defaultPrevented) return;
      steps -= 1;
      e.preventDefault();
    };
    window.addEventListener('keydown', tool);
    onTestFinished(() => window.removeEventListener('keydown', tool));

    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(steps).toBe(0);
    expect(onChoose).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('dismissed');
  });

  it('leaves Escape to a field that is being typed in', () => {
    const onChoose = vi.fn();
    render(
      <>
        <FirstVisitChooser onChoose={onChoose} />
        <input aria-label="Name" />
      </>
    );
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
    expect(onChoose).not.toHaveBeenCalled();
  });
});
