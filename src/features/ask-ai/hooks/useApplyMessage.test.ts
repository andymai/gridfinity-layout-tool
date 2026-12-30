import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useToastStore } from '@/core/store/toast';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useApplyReport } from '../store/applyReport';
import type { ApplyReport } from '../store/applyReport';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { useApplyMessage } from './useApplyMessage';

const collab = vi.hoisted(() => ({ isCollaborative: false }));
vi.mock('@/shared/hooks/useCollabMode', () => ({ useCollabMode: () => collab }));

const toasts = () => useToastStore.getState().toasts;
const messages = () => toasts().map(({ message, action }) => [message, action?.label]);

function applied(callId = 'toolu_a', report: Partial<ApplyReport> = {}): void {
  act(() => {
    useHistoryStore.getState().push(createTestLayout(), 'layout.setBaseplateParams');
    const step = useHistoryStore.getState().past.at(-1);
    useAskAiDecisions.getState().record(callId, { outcome: 'applied', summary: 'x' }, step);
    useApplyReport.setState({
      report: { callId, message: 'Applied', type: 'success', undoes: true, ...report },
    });
  });
}

const show = (panelOpen = false) =>
  renderHook(({ open }) => useApplyMessage('baseplate', open), {
    initialProps: { open: panelOpen },
  });

beforeEach(() => {
  resetAllStores();
  useHistoryStore.getState().clear();
  useApplyReport.setState({ report: null });
  collab.isCollaborative = false;
});

describe('useApplyMessage', () => {
  it('says it once, with an Undo, and not again after the message left', () => {
    const { unmount } = show();
    applied();
    expect(messages()).toEqual([['Applied', 'Undo']]);
    act(() => useToastStore.getState().removeToast(toasts()[0].id));
    unmount();
    show();
    expect(toasts()).toEqual([]);
  });

  it('puts the message of a newer Apply in place of the last one', () => {
    show();
    applied();
    applied('toolu_b', { message: 'Again' });
    expect(messages()).toEqual([['Again', 'Undo']]);
  });

  it('says it with no Undo in a shared room', () => {
    collab.isCollaborative = true;
    show();
    applied();
    expect(messages()).toEqual([['Applied', undefined]]);
  });

  it('says a failure with no Undo, and keeps it through an edit', () => {
    show();
    applied('toolu_a', { message: 'Failed', type: 'error', undoes: false });
    act(() => useHistoryStore.getState().push(createTestLayout(), 'bin.add'));
    expect(messages()).toEqual([['Failed', undefined]]);
  });

  it('leaves it to the row in an open panel, now and after it closes', () => {
    const { rerender } = show(true);
    applied();
    rerender({ open: false });
    expect(toasts()).toEqual([]);
  });
});
