import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LayoutConflictModal } from './LayoutConflictModal';

describe('LayoutConflictModal', () => {
  it('says what happened and offers the two versions', () => {
    render(<LayoutConflictModal isOpen pending={null} onChoose={() => {}} />);

    expect(screen.getByText('This layout changed in another window')).toBeInTheDocument();
    expect(screen.getByText(/The other version is saved in History/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use the other version' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Keep my changes' })).toBeEnabled();
  });

  it('reports the choice', () => {
    const onChoose = vi.fn();
    render(<LayoutConflictModal isOpen pending={null} onChoose={onChoose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Use the other version' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep my changes' }));

    expect(onChoose.mock.calls).toEqual([['theirs'], ['mine']]);
  });

  it('has no way to close it without a choice', () => {
    const onChoose = vi.fn();
    render(<LayoutConflictModal isOpen pending={null} onChoose={onChoose} />);

    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.getByText('This layout changed in another window')).toBeInTheDocument();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('locks both choices while one is carried out', () => {
    render(<LayoutConflictModal isOpen pending="mine" onChoose={() => {}} />);

    expect(screen.getByRole('button', { name: 'Use the other version' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Keep my changes/ })).toBeDisabled();
  });
});
