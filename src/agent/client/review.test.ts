import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession } from './session';
import type { BrowserCall, PreparedCall, Session, SessionHost, SessionState } from './session';

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const wall = (id: string): BrowserCall => ({
  id,
  name: 'propose_design_changes',
  input: { summary: 'Thicker walls', target: 'open', set: [{ path: 'wall', value: 2 }] },
});
const read: BrowserCall = { id: 'toolu_read', name: 'read_my_design', input: {} };
const asks = (...calls: BrowserCall[]): Response =>
  sse([
    ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
    ['message', { content: calls.map((call) => ({ type: 'tool_use', ...call })) }],
    ...calls.map((call): [string, unknown] => [
      'step',
      { id: call.id, kind: 'change', state: 'waiting', label: 'Preparing' },
    ]),
    ['pending', { calls, pending: { n: 1 } }],
  ]);
const answer = (): Response =>
  sse([
    ['message', { content: [{ type: 'text', text: 'Sure.' }] }],
    ['done', { turn: { question: 'Q', page: '/', locale: 'en', signature: 'a'.repeat(64) } }],
  ]);

const fetchMock = vi.fn<typeof fetch>();
const apply = vi.fn<NonNullable<SessionHost['apply']>>();
const answered = vi.fn<NonNullable<SessionHost['answered']>>();
let state: SessionState;
let session: Session;
let prepared: (call: BrowserCall) => Partial<PreparedCall>;
let prepareCalls: ReturnType<typeof vi.fn<SessionHost['prepareCalls']>>;
let stillFor: boolean;

const REFUSED = { outcome: 'refused', path: null, reason: 'The wall is too thick.' };
const first = () => state.exchanges[0];
const asking = (at: number): Promise<void> =>
  vi.waitFor(() => expect(state.exchanges[at].request?.state).toBe('asking'));

async function passACard(...calls: BrowserCall[]): Promise<void> {
  fetchMock.mockResolvedValueOnce(asks(...calls));
  await session.ask('Thicker walls?', '/');
  await asking(0);
  fetchMock.mockResolvedValueOnce(answer());
  await session.ask('What is a scoop?', '/');
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  state = { resting: false, fill: null, compacting: false, earlier: [], exchanges: [] };
  stillFor = true;
  prepared = () => ({});
  apply.mockResolvedValue({ outcome: 'applied', changed: 1 });
  prepareCalls = vi.fn<SessionHost['prepareCalls']>((calls) =>
    Promise.resolve(
      calls.map((call) => ({
        id: call.id,
        kind: call.name === read.name ? ('read' as const) : ('change' as const),
        title: 'Thicker walls',
        preview: null,
        data: { designId: 'design-1' },
        unavailable: false,
        ...prepared(call),
      }))
    )
  );
  session = createSession({
    state,
    changed: () => undefined,
    endpoint: '/api/docs-ask',
    storageKey: 'test:review',
    storage: () => null,
    settings: () => ({ analytics: false, locale: 'en' }),
    prepareCalls,
    apply,
    answered,
    stillFor: () => stillFor,
    declinedLabel: () => 'Not applied',
    newId: () => 'session-0001',
  });
});

describe('a change card that the reader passed with a new question', () => {
  it('stays on its answer, with the call as the model sent it', async () => {
    await passACard(wall('toolu_a'));
    expect(first()).toMatchObject({
      status: 'stopped',
      request: null,
      passed: { call: wall('toolu_a'), title: 'Thicker walls', data: { designId: 'design-1' } },
      // The app prepared it, so its step did not fail.
      steps: [{ id: 'toolu_a', state: 'done' }],
    });
  });

  it('applies after a second review, with no request to the server', async () => {
    await passACard(wall('toolu_a'));
    const sent = fetchMock.mock.calls.length;
    await session.review(first());
    expect(prepareCalls).toHaveBeenLastCalledWith([wall('toolu_a')], expect.anything());
    expect(first().request).toMatchObject({ state: 'asking', calls: [{ id: 'toolu_a' }] });
    expect(session.busy()).toBe(false);
    await session.answerRequest(first(), { changes: true });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(answered).toHaveBeenLastCalledWith(
      [expect.objectContaining({ id: 'toolu_a' })],
      [expect.objectContaining({ callId: 'toolu_a', status: 'shared' })]
    );
    expect(first()).toMatchObject({ request: null, applied: true, passed: null });
    expect(first().steps).toMatchObject([{ id: 'toolu_a', state: 'done' }]);
    expect(fetchMock.mock.calls).toHaveLength(sent);
    expect(session.busy()).toBe(false);
  });

  it('offers no second Apply after one that saved some of its designs', async () => {
    const made = [{ name: 'Tray', designId: 'tray' }];
    apply.mockResolvedValue({ ...REFUSED, reason: 'The device is full.', made });
    await passACard(wall('toolu_a'));
    await session.review(first());
    await session.answerRequest(first(), { changes: true });
    expect(first()).toMatchObject({ request: null, passed: { partly: true } });
    const calls = prepareCalls.mock.calls.length;
    await session.review(first());
    expect(prepareCalls.mock.calls).toHaveLength(calls);
    expect(first().request).toBeNull();
  });

  it('is gone after the reader says no to it', async () => {
    await passACard(wall('toolu_a'));
    await session.review(first());
    await session.answerRequest(first(), { changes: false });
    expect(apply).not.toHaveBeenCalled();
    expect(first()).toMatchObject({ request: null, passed: null });
    expect(first().steps).toMatchObject([{ label: 'Not applied' }]);
  });

  it('says why when the change no longer fits, and can be reviewed once more', async () => {
    await passACard(wall('toolu_a'));
    prepared = () => ({ data: null, settled: REFUSED });
    await session.review(first());
    expect(first()).toMatchObject({ request: null, passed: { problem: 'The wall is too thick.' } });
    expect(answered).toHaveBeenCalledTimes(1);
    prepared = () => ({});
    await session.review(first());
    expect(first().request?.state).toBe('asking');
  });

  it('says why when Apply refuses it, and says so when Apply fails', async () => {
    await passACard(wall('toolu_a'));
    await session.review(first());
    apply.mockResolvedValueOnce(REFUSED);
    await session.answerRequest(first(), { changes: true });
    expect(first()).toMatchObject({
      request: null,
      applied: false,
      passed: { problem: 'The wall is too thick.' },
    });
    await session.review(first());
    apply.mockRejectedValueOnce(new Error('disk full'));
    await session.answerRequest(first(), { changes: true });
    expect(first()).toMatchObject({ request: null, passed: { problem: null } });
  });

  it('waits in its row when the app cannot prepare it, or shows other work by then', async () => {
    await passACard(wall('toolu_a'));
    prepared = () => ({ unavailable: true });
    await session.review(first());
    expect(first()).toMatchObject({ request: null, passed: { problem: null } });
    prepareCalls.mockRejectedValueOnce(new Error('no chunk'));
    await session.review(first());
    expect(first()).toMatchObject({ request: null, passed: { problem: null } });
    prepared = () => ({});
    stillFor = false;
    await session.review(first());
    expect(first().request).toBeNull();
    expect(first().passed).not.toHaveProperty('problem');
  });

  it('counts as a failed step after a review that failed, until one goes through', async () => {
    await passACard(wall('toolu_a'));
    prepared = () => ({ unavailable: true });
    await session.review(first());
    expect(first().steps).toMatchObject([{ id: 'toolu_a', state: 'error' }]);
    prepared = () => ({});
    await session.review(first());
    await session.answerRequest(first(), { changes: true });
    expect(first().steps).toMatchObject([{ id: 'toolu_a', state: 'done' }]);
  });

  it('keeps its step after a review that the app refused with a reason', async () => {
    await passACard(wall('toolu_a'));
    prepared = () => ({ data: null, settled: REFUSED });
    await session.review(first());
    expect(first().steps).toMatchObject([{ id: 'toolu_a', state: 'done' }]);
  });

  it('goes back to its row at a new question, which carries no envelope of it', async () => {
    await passACard(wall('toolu_a'));
    await session.review(first());
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('And a label?', '/');
    const body = JSON.parse(fetchMock.mock.lastCall?.[1]?.body as string) as object;
    expect(body).not.toHaveProperty('passed');
    expect(first().request).toBeNull();
    expect(first().passed?.call).toEqual(wall('toolu_a'));
  });

  it('opens one card at a time', async () => {
    await passACard(wall('toolu_a'));
    fetchMock.mockResolvedValueOnce(asks(wall('toolu_b')));
    await session.ask('Thinner walls?', '/');
    await asking(2);
    await session.review(first());
    expect(first().request).toBeNull();
    expect(prepareCalls).toHaveBeenCalledTimes(2);
  });

  it('goes back to its row when Stop ends the preparation', async () => {
    await passACard(wall('toolu_a'));
    let ready: (calls: PreparedCall[]) => void = () => undefined;
    prepareCalls.mockImplementationOnce(() => new Promise((resolve) => (ready = resolve)));
    const review = session.review(first());
    expect(first().request?.state).toBe('loading');
    expect(session.busy()).toBe(true);
    session.stop();
    ready([]);
    await review;
    expect(first().request).toBeNull();
    expect(first().passed).not.toHaveProperty('problem');
    expect(session.busy()).toBe(false);
  });

  it('goes back to its row when Stop ends an Apply, unless the change went in', async () => {
    await passACard(wall('toolu_a'));
    const stopDuring = async (result: Promise<unknown>): Promise<void> => {
      await session.review(first());
      apply.mockImplementationOnce(() => {
        session.stop();
        return result;
      });
      await session.answerRequest(first(), { changes: true });
      expect(first().request).toBeNull();
      expect(session.busy()).toBe(false);
    };
    await stopDuring(Promise.resolve(REFUSED));
    expect(first().passed?.call).toEqual(wall('toolu_a'));
    expect(first().passed).not.toHaveProperty('problem');
    const stopped = Promise.reject(new DOMException('Stopped', 'AbortError'));
    stopped.catch(() => undefined);
    await stopDuring(stopped);
    expect(first().passed).not.toHaveProperty('problem');
    await stopDuring(Promise.resolve({ outcome: 'applied', changed: 1 }));
    expect(first()).toMatchObject({ passed: null, appliedHere: true });
  });

  it('leaves the next question free after Stop, also when the preparation never ends', async () => {
    await passACard(wall('toolu_a'));
    prepareCalls.mockImplementationOnce(() => new Promise(() => undefined));
    const review = session.review(first());
    session.stop();
    await review;
    fetchMock.mockResolvedValueOnce(answer());
    expect(await session.ask('And a label?', '/')).toBe(true);
    const body = JSON.parse(fetchMock.mock.lastCall?.[1]?.body as string) as object;
    // The server refuses a null envelope.
    expect(body).not.toHaveProperty('passed');
    expect(first().passed?.call).toEqual(wall('toolu_a'));
  });

  it('stays in the chat when the chat is condensed, and counts for no turn there', async () => {
    const turn = (question: string) => ({
      question,
      page: '/',
      locale: 'en',
      messages: [[{ type: 'text', text: 'Sure.' }]],
      signature: 'a'.repeat(64),
    });
    const closed = { turn: { ...turn('Thicker walls?'), decided: [] } };
    fetchMock.mockResolvedValueOnce(asks(wall('toolu_a')));
    await session.ask('Thicker walls?', '/');
    await asking(0);
    const [message, done] = [
      ['message', { content: [{ type: 'text', text: 'Sure.' }] }],
      ['done', { turn: turn('Q') }],
    ] as [string, unknown][];
    fetchMock.mockResolvedValueOnce(sse([['closed', closed], message, done]));
    await session.ask('B?', '/');
    for (const question of ['C?', 'D?', 'E?', 'F?', 'G?', 'H?']) {
      fetchMock.mockResolvedValueOnce(answer());
      await session.ask(question, '/');
    }
    const condensed = (kept: number) =>
      Response.json({
        summary: { text: 'So far.', signature: 'b'.repeat(64), turns: 2 },
        turns: Array.from({ length: kept }, () => turn('Q')),
      });
    fetchMock.mockResolvedValueOnce(condensed(6));
    expect(await session.compact()).toBe('done');
    expect(state.exchanges.map((e) => e.question).slice(0, 2)).toEqual(['Thicker walls?', 'C?']);
    await session.review(first());
    expect(first().request?.state).toBe('asking');

    // Its turn is in the summary now, so the next one to go is C?.
    await session.answerRequest(first(), { changes: false });
    fetchMock.mockResolvedValueOnce(condensed(5));
    expect(await session.compact()).toBe('done');
    expect(state.earlier.map((e) => e.question)).toEqual(['B?', 'Thicker walls?', 'C?']);
  });
});

describe('a passed request that leaves no card', () => {
  it('is a read, or a change that the app refused beside one', async () => {
    prepared = (call) => (call.name === read.name ? {} : { settled: REFUSED });
    await passACard(read, wall('toolu_a'));
    expect(first()).toMatchObject({ status: 'stopped', request: null });
    expect(first().passed).toBeUndefined();
  });
});
