// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallResult, PreparedCall } from '@/agent/client/sessionTypes';
import { PROPOSE_CHANGES, PROPOSE_DESIGN_CHANGES } from '@/agent/contract';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { createDefaultLayout } from '@/core/constants';
import type { Layout } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { CHANGE_REFUSALS, PREPARE_FAILED } from './changeRefusals';
import { callsAnswered, callsPrepared, changeUndone } from './changeOutcomes';

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({
  trackEvent: vi.fn(),
  getDeviceType: () => 'desktop',
}));

const TRACE = '00000000-0000-4000-8000-000000000001';
let next = 0;

const prepared = (id: string, extra: Partial<PreparedCall> = {}): PreparedCall => ({
  id,
  kind: 'change',
  title: 'Add a bin for "Secret name"',
  preview: null,
  data: null,
  unavailable: false,
  ...extra,
});

function propose(name: string, extra: Partial<PreparedCall> = {}): PreparedCall {
  const call = prepared(`call-${++next}`, extra);
  callsPrepared([{ id: call.id, name, input: {} }], [call]);
  return call;
}

const shared = (call: PreparedCall, data: unknown): CallResult => ({
  callId: call.id,
  status: 'shared',
  data,
});

const sent = (): unknown[] => vi.mocked(trackEvent).mock.calls.map(([, props]) => props);

beforeEach(() => {
  vi.mocked(trackEvent).mockClear();
  useHistoryStore.getState().clear();
});

describe('change outcomes', () => {
  it('sends one shown event, then one applied event with the trace', () => {
    const call = propose(PROPOSE_CHANGES);
    callsAnswered([call], [shared(call, { outcome: 'applied' })], TRACE);
    callsAnswered([call], [shared(call, { outcome: 'applied' })], TRACE);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
      ['ask_ai_change', { tool: PROPOSE_CHANGES, outcome: 'shown', reason: null, trace_id: null }],
      [
        'ask_ai_change',
        { tool: PROPOSE_CHANGES, outcome: 'applied', reason: null, trace_id: TRACE },
      ],
    ]);
  });

  it.each(['declined', 'unavailable'] as const)('sends %s as it is', (status) => {
    const call = propose(PROPOSE_CHANGES);
    callsAnswered([call], [{ callId: call.id, status }], TRACE);
    expect(sent().at(-1)).toMatchObject({ outcome: status, reason: null });
  });

  it('counts an opened window as applied', () => {
    const call = propose('open_export');
    callsAnswered([call], [shared(call, { outcome: 'opened' })], TRACE);
    expect(sent().at(-1)).toMatchObject({ tool: 'open_export', outcome: 'applied' });
  });

  it.each([
    ['mixed', CHANGE_REFUSALS[PROPOSE_CHANGES][0]],
    ['several', CHANGE_REFUSALS[PROPOSE_CHANGES][1]],
    ['app_error', { outcome: 'refused', path: null, reason: PREPARE_FAILED }],
    ['rejected', { outcome: 'refused', change: 1, reason: 'No bin is named "Secret name".' }],
  ])('gives the reason %s, never the text, and no shown event for it', (reason, settled) => {
    const call = propose(PROPOSE_CHANGES, { settled });
    callsAnswered([call], [shared(call, settled)], TRACE);
    expect(sent()).toEqual([
      { tool: PROPOSE_CHANGES, outcome: 'refused', reason, trace_id: TRACE },
    ]);
    expect(JSON.stringify(sent())).not.toContain('Secret');
  });

  it('calls a refusal at Apply stale', () => {
    const call = propose(PROPOSE_CHANGES);
    callsAnswered([call], [shared(call, { outcome: 'refused', reason: 'x' })], TRACE);
    expect(sent().at(-1)).toMatchObject({ outcome: 'refused', reason: 'stale' });
  });

  it('sends nothing for a read', () => {
    const call = propose('read_my_layout', { kind: 'read' });
    callsAnswered([call], [shared(call, { layout: null })], TRACE);
    expect(sent()).toEqual([]);
  });

  describe('undone', () => {
    const layoutBefore = (): Layout => createDefaultLayout();

    function applyLayout(): { call: PreparedCall; before: Layout } {
      const call = propose(PROPOSE_CHANGES);
      const before = layoutBefore();
      useHistoryStore.getState().push(before);
      useAskAiDecisions
        .getState()
        .record(call.id, { outcome: 'applied', summary: 'x' }, useHistoryStore.getState().past[0]);
      callsAnswered([call], [shared(call, { outcome: 'applied' })], TRACE);
      return { call, before };
    }

    // What undo() leaves, without the command bus that the restore needs.
    const undoTop = (): void =>
      useHistoryStore.setState(({ past, future }) => ({
        past: past.slice(0, -1),
        future: [{ ...past[past.length - 1], layout: layoutBefore() }, ...future],
      }));

    it('counts any Undo of the applied step, once', () => {
      const { before } = applyLayout();
      undoTop();
      useHistoryStore.setState({ past: [{ layout: before, commandType: 'unknown' }], future: [] });
      undoTop();
      expect(sent().filter((p) => (p as { outcome: string }).outcome === 'undone')).toEqual([
        { tool: PROPOSE_CHANGES, outcome: 'undone', reason: null, trace_id: TRACE },
      ]);
    });

    it('does not count an edit on top, its own Undo, or a cleared history', () => {
      applyLayout();
      useHistoryStore.getState().push(layoutBefore());
      undoTop();
      useHistoryStore.getState().clear();
      expect(sent()).toHaveLength(2);
    });

    it('sends applied before undone when Undo comes while the answer still waits', () => {
      const call = propose(PROPOSE_DESIGN_CHANGES);
      changeUndone(call.id);
      expect(sent()).toHaveLength(1);
      callsAnswered([call], [shared(call, { outcome: 'applied' })], TRACE);
      expect(sent().map((p) => (p as { outcome: string }).outcome)).toEqual([
        'shown',
        'applied',
        'undone',
      ]);
    });
  });
});
