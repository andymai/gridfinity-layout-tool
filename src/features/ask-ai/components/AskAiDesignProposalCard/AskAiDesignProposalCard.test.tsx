import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { AskAiDesignProposalCard } from './AskAiDesignProposalCard';

const CALL: PreparedCall = {
  id: 'proposal-1',
  kind: 'change',
  title: 'Make it wider',
  preview: null,
  unavailable: false,
  data: {
    tool: 'design',
    input: {},
    target: 'open',
    designId: 'd1',
    name: null,
    changes: [{ path: 'width', from: 1, to: 3 }],
    plan: null,
  },
};

function show(props: Partial<Parameters<typeof AskAiDesignProposalCard>[0]> = {}) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <AskAiDesignProposalCard
      name="Screw bin"
      summary="Make it wider"
      call={CALL}
      missing={false}
      refusal={null}
      busy={false}
      onApply={onApply}
      onClose={onClose}
      {...props}
    />
  );
  return { onApply, onClose };
}

describe('AskAiDesignProposalCard', () => {
  it('names the design, shows the changes, and takes the decision of the maker', () => {
    const { onApply, onClose } = show();
    const card = screen.getByRole('dialog', { name: 'Changes to Screw bin from an assistant' });
    expect(card).not.toHaveAttribute('aria-modal');
    expect(screen.getByText('Make it wider')).toBeInTheDocument();
    expect(screen.getByText(/Width/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: "Don't apply" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('waits with no Apply while the design opens', () => {
    show({ call: null });
    expect(screen.getByRole('status')).toHaveTextContent('Opening the design');
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('says that the design is not on this device, with no Apply', () => {
    show({ call: null, missing: true });
    expect(screen.getByText(/is not on this device yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });

  it.each([
    [
      'the designer refused them',
      {
        call: {
          ...CALL,
          data: null,
          settled: { outcome: 'refused', path: null, reason: 'Too wide.' },
        },
      },
    ],
    ['Apply did not take them', { refusal: 'Too wide.' }],
  ])('shows why the changes do not fit when %s, with no Apply', (_name, props) => {
    show(props);
    expect(screen.getByRole('status')).toHaveTextContent(
      'These changes do not fit the design now: Too wide.'
    );
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });

  it('holds both buttons while Apply runs', () => {
    show({ busy: true });
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Don't apply" })).toBeDisabled();
  });

  it('takes the focus, and closes on Escape', () => {
    const { onClose } = show();
    const card = screen.getByRole('dialog');
    expect(card).toHaveFocus();
    const page = vi.fn();
    window.addEventListener('keydown', page);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Apply' }), { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Apply' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(page).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', page);
  });

  it('keeps Escape from a card that applies', () => {
    const { onClose } = show({ busy: true });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ['the control that had the focus', true],
    ['the first control of the designer when that control is gone', false],
  ])('gives the focus on close to %s', (_name, stays) => {
    document.body.innerHTML =
      '<button id="opener">Open</button><main><button id="first">First</button></main>';
    const opener = document.getElementById('opener');
    opener?.focus();
    const view = render(
      <AskAiDesignProposalCard
        name="Screw bin"
        summary="Make it wider"
        call={CALL}
        missing={false}
        refusal={null}
        busy={false}
        onApply={() => undefined}
        onClose={() => undefined}
      />
    );
    if (!stays) opener?.remove();
    view.unmount();
    expect(document.activeElement?.id).toBe(stays ? 'opener' : 'first');
    document.body.innerHTML = '';
  });
});
