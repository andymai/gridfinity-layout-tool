import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';
import { Dialog } from '@/design-system';

// German, so a label that is not translated shows.
vi.mock('@/i18n', async () => {
  const { default: de } = await import('@/i18n/locales/de.json');
  return { useTranslation: () => (key: keyof typeof de) => de[key] };
});

describe('ConfirmDialog', () => {
  const defaultProps = {
    isOpen: true,
    title: 'Confirm Action',
    message: 'Are you sure you want to proceed?',
    confirmText: 'Confirm',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks the question, and opens with the focus on the translated Cancel', () => {
    render(<ConfirmDialog {...defaultProps} />);
    expect(screen.getByRole('dialog', { name: 'Confirm Action' })).toHaveAccessibleDescription(
      'Are you sure you want to proceed?'
    );
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toHaveFocus();
  });

  it('takes another label for Cancel', () => {
    render(<ConfirmDialog {...defaultProps} cancelText="No, keep" />);
    expect(screen.getByRole('button', { name: 'No, keep' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abbrechen' })).toBeNull();
  });

  it('closes after it confirms', () => {
    const order: string[] = [];
    render(
      <ConfirmDialog
        {...defaultProps}
        onConfirm={() => order.push('confirm')}
        onCancel={() => order.push('close')}
      />
    );
    fireEvent.click(screen.getByText('Confirm'));
    expect(order).toEqual(['confirm', 'close']);
  });

  it('only closes when the answer is Cancel', () => {
    render(<ConfirmDialog {...defaultProps} />);
    fireEvent.click(screen.getByText('Abbrechen'));
    expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
    expect(defaultProps.onConfirm).not.toHaveBeenCalled();
  });

  describe('opened from a dialog', () => {
    // A browser renders the close between two listeners of one key press.
    // `flushSync` gives the test that order.
    function Settings({ onClose }: { onClose: () => void }) {
      const [confirming, setConfirming] = useState(false);
      return (
        <Dialog.Root open onClose={onClose} aria-label="Settings">
          <button type="button" onClick={() => setConfirming(true)}>
            Clear
          </button>
          <ConfirmDialog
            {...defaultProps}
            isOpen={confirming}
            onCancel={() => flushSync(() => setConfirming(false))}
          />
        </Dialog.Root>
      );
    }

    it('opens above that dialog', () => {
      render(<Settings onClose={vi.fn()} />);
      fireEvent.click(screen.getByText('Clear'));

      const layer = (name: string): number =>
        Number(screen.getByRole('dialog', { name }).style.zIndex);
      expect(layer('Confirm Action')).toBeGreaterThan(layer('Settings'));
    });

    it('takes one Escape for itself, and leaves the next to that dialog', () => {
      const closeSettings = vi.fn();
      render(<Settings onClose={closeSettings} />);
      fireEvent.click(screen.getByText('Clear'));

      fireEvent.keyDown(screen.getByText('Abbrechen'), { key: 'Escape' });
      expect(screen.queryByText('Confirm Action')).toBeNull();
      expect(closeSettings).not.toHaveBeenCalled();

      fireEvent.keyDown(screen.getByText('Clear'), { key: 'Escape' });
      expect(closeSettings).toHaveBeenCalledTimes(1);
    });
  });
});
