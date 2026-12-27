import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DeleteAccountDialog } from './DeleteAccountDialog';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}::${JSON.stringify(params)}` : key,
}));

describe('DeleteAccountDialog', () => {
  it('returns null when closed', () => {
    const { container } = render(
      <DeleteAccountDialog isOpen={false} localCount={3} onConfirm={vi.fn()} onCancel={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('clicking the destructive Delete emits onConfirm', () => {
    const onConfirm = vi.fn();
    render(
      <DeleteAccountDialog isOpen={true} localCount={3} onConfirm={onConfirm} onCancel={vi.fn()} />
    );
    fireEvent.click(screen.getByText('syncDialog.deleteAccount.confirm'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('clicking Cancel emits onCancel (not onConfirm)', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <DeleteAccountDialog isOpen={true} localCount={3} onConfirm={onConfirm} onCancel={onCancel} />
    );
    fireEvent.click(screen.getByText('common.cancel'));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('passes localCount to the local-data note', () => {
    render(
      <DeleteAccountDialog isOpen={true} localCount={5} onConfirm={vi.fn()} onCancel={vi.fn()} />
    );
    expect(screen.getByText(/"count":5/)).toBeInTheDocument();
  });

  it('names no number when some of what is here could not be read', () => {
    render(
      <DeleteAccountDialog isOpen={true} localCount={null} onConfirm={vi.fn()} onCancel={vi.fn()} />
    );
    expect(screen.getByText('syncDialog.deleteAccount.localNoteUncounted')).toBeInTheDocument();
  });

  it('cannot be closed or confirmed again while the deletion runs, and says so', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <DeleteAccountDialog
        isOpen={true}
        localCount={3}
        isDeleting
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    expect(screen.getByText('syncDialog.deleteAccount.deleting')).toHaveFocus();
    fireEvent.click(screen.getByText('syncDialog.deleteAccount.confirm'));
    fireEvent.click(screen.getByText('common.cancel'));
    fireEvent.click(screen.getByLabelText('common.closeDialog'));
    fireEvent.click(screen.getByTestId('dialog-overlay'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});
