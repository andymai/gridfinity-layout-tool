import { describe, expect, it, vi } from 'vitest';
import {
  COST_LINE_FROM,
  costLineDue,
  errorNotice,
  isNetworkFailure,
  markAnswered,
  markBroken,
  noteEvent,
  restoredExchanges,
  thanksLineDue,
} from '@/agent/client/exchange';
import type { StoredTurn } from '@/agent/client/history';
import type { Exchange, PreparedCall } from '@/agent/client/sessionTypes';
import { PREPARE_FAILED, PREPARE_FAILED_GENERAL } from '@/agent/contract/prepareFailure';

const NETWORK_MESSAGES = [
  'Load failed',
  'Failed to fetch',
  'NetworkError when attempting to fetch resource.',
];

function exchange(): Exchange {
  return {
    id: 1,
    question: 'How many bins fit?',
    page: '/',
    text: '',
    thinking: '',
    steps: [],
    plans: {},
    status: 'waiting',
    request: null,
    personal: false,
    notice: null,
    applied: false,
    traceId: null,
    feedback: null,
    stored: false,
  };
}

describe('the step of a look that gave no picture', () => {
  const look: PreparedCall = {
    id: 'toolu_p',
    title: '',
    preview: null,
    data: null,
    unavailable: false,
  };
  const stateAfter = (data: unknown): string => {
    const target: Exchange = {
      ...exchange(),
      steps: [{ id: 'toolu_p', kind: 'yours', state: 'running', label: '', key: 'seePhoto' }],
    };
    markAnswered(target, [look], [{ callId: 'toolu_p', status: 'shared', data }], () => 'No');
    return target.steps[0].state;
  };

  it.each(['noPhoto', 'failed', 'limit'])('reads as failed for %s', (outcome) => {
    expect(stateAfter({ outcome })).toBe('error');
  });

  it('reads as done for a picture that went out, and for data with no outcome', () => {
    expect(stateAfter({ outcome: 'shown', sha256: 'a', width: 1, height: 1 })).toBe('done');
    expect(stateAfter({ photo: null, missing: 'failed' })).toBe('done');
    expect(stateAfter(null)).toBe('done');
  });
});

describe('the step of a change that the browser answered', () => {
  const change: PreparedCall = {
    id: 'toolu_c',
    kind: 'change',
    title: 'Add a bin',
    preview: null,
    data: null,
    unavailable: false,
  };
  const refused = (reason: string) => ({ outcome: 'refused', change: null, reason });

  it.each([
    [{ status: 'unavailable' }, 'error'],
    [{ status: 'failed' }, 'error'],
    [{ status: 'shared', data: refused(PREPARE_FAILED) }, 'error'],
    [{ status: 'shared', data: refused(PREPARE_FAILED_GENERAL) }, 'error'],
    [{ status: 'declined' }, 'done'],
    [{ status: 'shared', data: { outcome: 'applied' } }, 'done'],
    [{ status: 'shared', data: refused('Two bins overlap.') }, 'done'],
  ] as const)('after %o is %s, also after a reload', (result, state) => {
    const answered = { callId: 'toolu_c', ...result };
    const target: Exchange = {
      ...exchange(),
      steps: [{ id: 'toolu_c', kind: 'change', state: 'waiting', label: 'Add a bin' }],
    };
    markAnswered(target, [change], [answered], () => 'Not applied');
    expect(target.steps[0].state).toBe(state);

    const stored: StoredTurn = {
      question: 'Add a bin',
      page: '/',
      locale: 'en',
      signature: 's',
      messages: [[{ type: 'tool_use', id: 'toolu_c', name: 'propose_changes', input: {} }]],
      results: [answered],
    };
    const { exchanges } = restoredExchanges({ sessionId: 's', turns: [stored] }, () => 1);
    expect(exchanges[0].steps[0].state).toBe(state);
  });

  it('leaves a read that was not available as it is', () => {
    const target: Exchange = {
      ...exchange(),
      steps: [{ id: 'toolu_c', kind: 'yours', state: 'waiting', label: 'Read' }],
    };
    const read = { ...change, kind: undefined, unavailable: true };
    markAnswered(target, [read], [{ callId: 'toolu_c', status: 'unavailable' }], () => 'No');
    expect(target.steps[0].state).toBe('done');
  });
});

describe('isNetworkFailure', () => {
  it.each(NETWORK_MESSAGES)('treats a TypeError "%s" as a network failure', (message) => {
    expect(isNetworkFailure(new TypeError(message))).toBe(true);
  });

  it('rejects a TypeError with another message', () => {
    expect(
      isNetworkFailure(new TypeError("Cannot read properties of undefined (reading 'x')"))
    ).toBe(false);
  });

  it('rejects other error types that carry a network message', () => {
    expect(isNetworkFailure(new Error('Failed to fetch'))).toBe(false);
    expect(isNetworkFailure(new SyntaxError('Load failed'))).toBe(false);
  });

  it('rejects values that are not errors', () => {
    expect(isNetworkFailure('Load failed')).toBe(false);
    expect(isNetworkFailure(null)).toBe(false);
    expect(isNetworkFailure(undefined)).toBe(false);
  });
});

describe('errorNotice', () => {
  it.each([
    [500, 'busy', 'busy'],
    [500, 'unavailable', 'unavailable'],
    [500, 'failed', 'serverFailed'],
    [500, 'SERVER_ERROR', 'serverFailed'],
    [502, null, 'serverFailed'],
    [400, 'VALIDATION_ERROR', 'unavailable'],
    [403, 'UNAUTHORIZED', 'unavailable'],
    [503, 'SERVICE_UNAVAILABLE', 'unavailable'],
    [0, null, 'failed'],
    [402, 'NO_CREDITS', 'noCredits'],
    [402, 'SUPPORTERS_ONLY', 'supportersOnly'],
    [429, 'ALLOWANCE_USED', 'allowanceUsed'],
  ])('words the status %i with the code %s as %s', (status, code, notice) => {
    expect(errorNotice(status, code)).toBe(notice);
  });
});

describe('markBroken', () => {
  it.each(NETWORK_MESSAGES)(
    'markBroken skips captureException for network load failures (%s)',
    (message) => {
      const target = exchange();
      const lost = vi.fn<(error: Error) => void>();

      markBroken(target, new TypeError(message), lost);

      expect(lost).not.toHaveBeenCalled();
      expect(target.status).toBe('error');
      expect(target.notice).toBe('failed');
    }
  );

  it.each([
    new TypeError('undefined is not a function'),
    new SyntaxError('Unexpected token < in JSON at position 0'),
    new Error('HTTP 500'),
  ])('markBroken still reports non-network errors (%s)', (caught) => {
    const target = exchange();
    const lost = vi.fn<(error: Error) => void>();

    markBroken(target, caught, lost);

    expect(lost).toHaveBeenCalledWith(caught);
    expect(target.status).toBe('error');
    expect(target.notice).toBe('failed');
  });

  it('markBroken still reports a thrown value that is not an error', () => {
    const target = exchange();
    const lost = vi.fn<(error: Error) => void>();

    markBroken(target, 'broken stream', lost);

    expect(lost).toHaveBeenCalledWith(new Error('broken stream'));
    expect(target.status).toBe('error');
  });
});

describe('costLineDue', () => {
  const done = (askedToday: number | undefined, extra: Partial<Exchange> = {}): Exchange => ({
    ...exchange(),
    status: 'done',
    ...(askedToday === undefined ? {} : { askedToday }),
    ...extra,
  });

  it('follows a whole answer from the third question of the day on', () => {
    expect(COST_LINE_FROM).toBe(3);
    expect(costLineDue(done(2))).toBe(false);
    expect(costLineDue(done(3))).toBe(true);
    expect(costLineDue(done(7))).toBe(true);
  });

  it('never follows an uncounted, unfinished or failed answer', () => {
    expect(costLineDue(done(undefined))).toBe(false);
    expect(costLineDue(done(3, { status: 'streaming' }))).toBe(false);
    expect(costLineDue(done(3, { status: 'error' }))).toBe(false);
    expect(costLineDue(done(3, { notice: 'truncated' }))).toBe(false);
  });
});

describe('thanksLineDue', () => {
  const answered = (extra: Partial<Exchange>): Exchange => ({
    ...exchange(),
    status: 'done',
    applied: true,
    appliedHere: true,
    ...extra,
  });

  it('follows a whole answer whose turn applied a change, on any question of the day', () => {
    expect(thanksLineDue(answered({}))).toBe(true);
    expect(thanksLineDue(answered({ askedToday: 1 }))).toBe(true);
  });

  it('never follows an answer that applied nothing, or one that did not finish', () => {
    expect(thanksLineDue({ ...exchange(), status: 'done', applied: true })).toBe(false);
    expect(thanksLineDue(answered({ status: 'streaming' }))).toBe(false);
    expect(thanksLineDue(answered({ status: 'error' }))).toBe(false);
    expect(thanksLineDue(answered({ notice: 'appliedRetry' }))).toBe(false);
  });

  const change: PreparedCall = {
    id: 'toolu_c',
    kind: 'change',
    title: 'Add a bin',
    preview: null,
    data: null,
    unavailable: false,
  };
  const afterApply = (data: unknown): Exchange => {
    const target: Exchange = { ...exchange(), status: 'done' };
    markAnswered(target, [change], [{ callId: 'toolu_c', status: 'shared', data }], () => 'No');
    return target;
  };

  it('follows an Apply that wrote the change', () => {
    const target = afterApply({ outcome: 'applied' });
    expect(target.applied).toBe(true);
    expect(thanksLineDue(target)).toBe(true);
  });

  it('follows a cutout Apply that wrote pockets, and not a fit that only named a smaller bin', () => {
    expect(
      thanksLineDue(afterApply({ outcome: 'applied', added: 1, changed: 0, removed: 0 }))
    ).toBe(true);
    const fit = afterApply({
      outcome: 'applied',
      added: 0,
      changed: 0,
      removed: 0,
      room: { width: 2, depth: 1 },
    });
    expect(thanksLineDue(fit)).toBe(false);
  });

  it('does not follow a card that only opened a window, such as Copy settings', () => {
    const target = afterApply({ outcome: 'opened' });
    expect(target.applied).toBe(true);
    expect(thanksLineDue(target)).toBe(false);
  });

  it('does not follow a restored answer, so a reload thanks nothing again', () => {
    const turn: StoredTurn = {
      question: 'Add a bin',
      page: 'app/layout',
      locale: 'en',
      signature: 'a'.repeat(64),
      messages: [],
      results: [{ callId: 'toolu_c', status: 'shared', data: { outcome: 'applied' } }],
    };
    let id = 0;
    const [restored] = restoredExchanges({ sessionId: 's1', turns: [turn] }, () => ++id).exchanges;
    expect(restored?.applied).toBe(true);
    expect(restored !== undefined && thanksLineDue(restored)).toBe(false);
  });
});

describe('a round that another level does again', () => {
  it('takes back its text and its own steps, and keeps the steps before it', () => {
    const target = exchange();
    noteEvent(target, 'step', { id: 'a', text: 'Reading Layouts', state: 'done' });
    noteEvent(target, 'step', { id: 'b', text: 'Reading your design', state: 'running' });
    noteEvent(target, 'text', { text: 'I will move the pocket.' });
    noteEvent(target, 'redo', { steps: ['b', 'c'] });
    expect(target.text).toBe('');
    expect(target.steps.map((step) => step.id)).toEqual(['a']);
  });
});
