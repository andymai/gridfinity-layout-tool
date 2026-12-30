// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallResult, PreparedCall } from '@/agent/client/sessionTypes';
import { PROPOSE_CHANGES, PROPOSE_DESIGN_CHANGES } from '@/agent/contract';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { createDefaultLayout } from '@/core/constants';
import type { Layout } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { PREPARE_FAILED, PREPARE_FAILED_GENERAL } from '@/agent/contract/prepareFailure';
import { CHANGE_REFUSALS } from './changeRefusals';
import { callsAnswered, callsPrepared, changeShown, changeUndone } from './changeOutcomes';

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({
  trackEvent: vi.fn(),
  getDeviceType: () => 'desktop',
}));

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
  if (call.settled === undefined) changeShown(call.id);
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
  it('marks a card that the reader reviews again, so each card counts once as shown', () => {
    const call = propose(PROPOSE_CHANGES);
    const again = prepared(call.id);
    callsPrepared([{ id: call.id, name: PROPOSE_CHANGES, input: {} }], [again]);
    changeShown(call.id);
    callsAnswered([again], [shared(again, { outcome: 'applied' })]);
    expect(sent()).toEqual([
      { tool: PROPOSE_CHANGES, outcome: 'shown', reason: null },
      { tool: PROPOSE_CHANGES, outcome: 'shown', reason: null, again: true },
      { tool: PROPOSE_CHANGES, outcome: 'applied', reason: null, again: true },
    ]);
  });

  it('sends one shown event, then one applied event, with no id of the chat', () => {
    const call = propose(PROPOSE_CHANGES);
    callsAnswered([call], [shared(call, { outcome: 'applied' })]);
    callsAnswered([call], [shared(call, { outcome: 'applied' })]);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
      ['ask_ai_change', { tool: PROPOSE_CHANGES, outcome: 'shown', reason: null }],
      ['ask_ai_change', { tool: PROPOSE_CHANGES, outcome: 'applied', reason: null }],
    ]);
  });

  it('sends how the chat started and the level that proposed the change with each outcome', () => {
    const effort = { started: 'quick', level: 'standard' } as const;
    const call = prepared('leveled');
    callsPrepared([{ id: call.id, name: PROPOSE_CHANGES, input: {} }], [call], effort);
    changeShown(call.id);
    callsAnswered([call], [shared(call, { outcome: 'applied' })]);
    changeUndone(call.id);
    expect(sent()).toEqual(
      ['shown', 'applied', 'undone'].map((outcome) => ({
        tool: PROPOSE_CHANGES,
        outcome,
        reason: null,
        ...effort,
      }))
    );
  });

  it('counts a card once, and only when it is on screen', () => {
    const call = prepared('closed-panel');
    callsPrepared([{ id: call.id, name: PROPOSE_CHANGES, input: {} }], [call]);
    expect(sent()).toEqual([]);
    changeShown(call.id);
    changeShown(call.id);
    expect(sent()).toHaveLength(1);
  });

  it('forgets a card that the reader left when the next request comes', () => {
    const left = propose(PROPOSE_CHANGES);
    propose(PROPOSE_DESIGN_CHANGES);
    callsAnswered([left], [{ callId: left.id, status: 'declined' }]);
    expect(sent()).toHaveLength(2);
  });

  it.each(['declined', 'unavailable'] as const)('sends %s as it is', (status) => {
    const call = propose(PROPOSE_CHANGES);
    callsAnswered([call], [{ callId: call.id, status }]);
    expect(sent().at(-1)).toMatchObject({ outcome: status, reason: null });
  });

  it('counts an opened window as applied', () => {
    const call = propose('open_export');
    callsAnswered([call], [shared(call, { outcome: 'opened' })]);
    expect(sent().at(-1)).toMatchObject({ tool: 'open_export', outcome: 'applied' });
  });

  it('counts a sent report as applied, and none of its text', () => {
    const call = propose('send_report', { data: { tool: 'report', text: 'Secret text' } });
    callsAnswered([call], [shared(call, { outcome: 'sent' })]);
    expect(sent().at(-1)).toEqual({ tool: 'send_report', outcome: 'applied', reason: null });
    changeUndone(call.id);
    expect(sent()).toHaveLength(2);
    expect(JSON.stringify(sent())).not.toContain('Secret');
  });

  it.each([{ outcome: 'unconfirmed' }, { outcome: 'refused', reason: 'x', tried: true }])(
    'counts a report that failed after Send as an app error: %o',
    (data) => {
      const call = propose('send_report');
      callsAnswered([call], [shared(call, data)]);
      expect(sent().at(-1)).toMatchObject({ outcome: 'refused', reason: 'app_error' });
    }
  );

  it.each([
    ['mixed', CHANGE_REFUSALS[PROPOSE_CHANGES][0]],
    ['several', CHANGE_REFUSALS[PROPOSE_CHANGES][1]],
    ['app_error', { outcome: 'refused', path: null, reason: PREPARE_FAILED }],
    ['app_error', { outcome: 'refused', change: null, reason: PREPARE_FAILED_GENERAL }],
    ['rejected', { outcome: 'refused', change: 1, reason: 'No bin is named "Secret name".' }],
  ])('gives the reason %s, never the text, and no shown event for it', (reason, settled) => {
    const call = propose(PROPOSE_CHANGES, { settled });
    expect(sent()).toHaveLength(1);
    callsAnswered([call], [shared(call, settled)]);
    expect(sent()).toEqual([{ tool: PROPOSE_CHANGES, outcome: 'refused', reason }]);
    expect(JSON.stringify(sent())).not.toContain('Secret');
  });

  it('counts the card of a design change that could not be prepared as shown, and its failure once', () => {
    const settled = { outcome: 'refused', path: null, reason: PREPARE_FAILED };
    const call = prepared('failed-card', { settled, unavailable: true });
    callsPrepared([{ id: call.id, name: PROPOSE_DESIGN_CHANGES, input: {} }], [call]);
    const refused = { tool: PROPOSE_DESIGN_CHANGES, outcome: 'refused', reason: 'app_error' };
    expect(sent()).toEqual([refused]);
    changeShown(call.id);
    changeShown(call.id);
    callsAnswered([call], [shared(call, settled)]);
    expect(sent()).toEqual([
      refused,
      { tool: PROPOSE_DESIGN_CHANGES, outcome: 'shown', reason: null },
    ]);
  });

  it('calls a refusal at Apply stale', () => {
    const call = propose(PROPOSE_CHANGES);
    callsAnswered([call], [shared(call, { outcome: 'refused', reason: 'x' })]);
    expect(sent().at(-1)).toMatchObject({ outcome: 'refused', reason: 'stale' });
  });

  it('sends nothing for a read', () => {
    const call = propose('read_my_layout', { kind: 'read' });
    callsAnswered([call], [shared(call, { layout: null })]);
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
      callsAnswered([call], [shared(call, { outcome: 'applied' })]);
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
        { tool: PROPOSE_CHANGES, outcome: 'undone', reason: null },
      ]);
    });

    it('counts an Undo of a step whose layout got a late effect of an earlier edit', () => {
      applyLayout();
      useHistoryStore.getState().amendPast((layout) => ({ ...layout, name: 'Late' }));
      undoTop();
      expect(sent().at(-1)).toMatchObject({ outcome: 'undone' });
    });

    it('counts an Undo after the decision rows dropped the change', () => {
      const { call } = applyLayout();
      for (let i = 0; i < 40; i++) {
        useAskAiDecisions.getState().record(`later-${i}`, { outcome: 'declined', summary: 'x' });
      }
      expect(call.id in useAskAiDecisions.getState().decisions).toBe(false);
      undoTop();
      expect(sent().at(-1)).toMatchObject({ outcome: 'undone' });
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
      callsAnswered([call], [shared(call, { outcome: 'applied' })]);
      expect(sent().map((p) => (p as { outcome: string }).outcome)).toEqual([
        'shown',
        'applied',
        'undone',
      ]);
    });
  });
});
