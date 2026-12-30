import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import { ProposalBar } from './ProposalBar';

const offer = (answer: ReturnType<typeof usePreviewAnswer.getState>['answer']): void =>
  act(() => usePreviewAnswer.setState({ answer }));

describe('ProposalBar', () => {
  beforeEach(() => usePreviewAnswer.setState({ answer: null }));

  it('says that the change is not applied, and takes the answer', () => {
    const apply = vi.fn();
    const discard = vi.fn();
    render(<ProposalBar />);
    offer({ applyLabel: 'Make a new design', apply, discard });
    const bar = screen.getByRole('group', { name: 'Preview, not applied yet' });
    expect(bar).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make a new design' }));
    expect(apply).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(discard).toHaveBeenCalledOnce();
  });

  it('turns its buttons off while the card takes no answer', () => {
    render(<ProposalBar />);
    offer({ applyLabel: 'Apply', apply: null, discard: null });
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
  });

  it('shows nothing without a card', () => {
    const { container } = render(<ProposalBar />);
    expect(container).toBeEmptyDOMElement();
  });
});
