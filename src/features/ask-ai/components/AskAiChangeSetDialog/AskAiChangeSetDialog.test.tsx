import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { layoutRevision } from '@/core/cqrs/changeSet';
import { useLayoutStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { AskAiChangeSetDialog } from './AskAiChangeSetDialog';
import type { ChangeSetSource } from './AskAiChangeSetDialog';

const layout = createTestLayout({ name: 'Desk' });

const ready = (x: number): ChangeSetSource => ({
  kind: 'ready',
  changeSet: {
    v: 1,
    layoutId: 'desk',
    baseRev: layoutRevision(layout),
    summary: 'Add a bin for M3 screws',
    ops: [
      {
        op: 'addBin',
        layer: { id: layout.layers[0]?.id ?? '' },
        x,
        y: 1,
        width: 1,
        depth: 1,
        height: 3,
        label: 'M3 screws',
      },
    ],
  },
});

function show(source: ChangeSetSource) {
  const onClose = vi.fn();
  const onApplied = vi.fn();
  render(
    <AskAiChangeSetDialog
      source={source}
      open
      title="Changes"
      appliedMessage="Applied"
      onClose={onClose}
      onApplied={onApplied}
    >
      <p>More</p>
    </AskAiChangeSetDialog>
  );
  return { onClose, onApplied };
}

beforeEach(() => {
  resetAllStores();
  useLayoutStore.setState({ layout, activeLayoutId: layoutId('desk') });
});

describe('AskAiChangeSetDialog', () => {
  it('applies the set, says so with the message of its host, and then closes', () => {
    const { onClose, onApplied } = show(ready(2));
    expect(screen.getByRole('dialog', { name: 'Changes' })).toBeInTheDocument();
    expect(screen.getByText('More')).toBeInTheDocument();
    const before = useLayoutStore.getState().layout.bins.length;
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(useLayoutStore.getState().layout.bins).toHaveLength(before + 1);
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(['Applied']);
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers no Apply for a set that the layout refuses', () => {
    const { onClose, onApplied } = show(ready(99));
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('offers no Apply while another layout is open', () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('bench') });
    show(ready(2));
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });

  it('shows why a set did not open', () => {
    show({ kind: 'failed', failure: 'proposalNoLayout' });
    expect(screen.getByText(/is not on this device yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });
});
