import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act } from '@testing-library/react';
import { useSettingsStore } from '@/core/store/settings';
import type { SessionUser } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import { noteSupporter, useSupporter } from '@/shared/supporter';
import { resetAllStores } from '@/test/testUtils';
import {
  checkAskAiAvailability,
  noteLeft,
  noteSaid,
  refreshAskAiStatus,
  resetAskAiAvailability,
  useAskAiStore,
} from './askAiStore';
import type { FreeLeft, Rest } from '@/agent/client/sessionTypes';

const fetchMock = vi.fn<typeof fetch>();

function serverDoor(enabled: boolean): void {
  fetchMock.mockResolvedValue(Response.json({ enabled, resting: false }));
}

beforeEach(() => {
  resetAllStores();
  resetAskAiAvailability();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  resetAskAiAvailability();
  vi.unstubAllGlobals();
});

describe('Ask AI availability', () => {
  it('shows with the door open', async () => {
    serverDoor(true);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState().available).toBe(true);
    useAskAiStore.getState().setOpen(true);
    expect(useAskAiStore.getState().open).toBe(true);
  });

  it('hides each way in while Show Ask AI is off, closes an open panel, and shows again when it is on', async () => {
    const show = (on: boolean) => useSettingsStore.getState().updateSetting('showAskAi', on);
    serverDoor(true);
    await checkAskAiAvailability();
    useAskAiStore.getState().setOpen(true);
    show(false);
    expect(useAskAiStore.getState()).toMatchObject({ door: true, available: false, open: false });
    useAskAiStore.getState().focusQuestion();
    expect(useAskAiStore.getState().open).toBe(false);
    show(true);
    expect(useAskAiStore.getState().available).toBe(true);

    // Off before the page loads: the door can be open, and Ask AI still does not show.
    resetAskAiAvailability();
    show(false);
    serverDoor(true);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({ door: true, available: false });
  });

  it('keeps the way in: the button for a toggle, the shortcut by default, or the way that the caller names', () => {
    const state = () => useAskAiStore.getState();
    useAskAiStore.setState({ available: true });
    state().focusQuestion('palette');
    expect(state()).toMatchObject({ open: true, way: 'palette' });
    state().toggle();
    expect(state()).toMatchObject({ open: false, way: 'palette' });
    state().toggle();
    expect(state()).toMatchObject({ open: true, way: 'button' });
    state().setOpen(false);
    state().focusQuestion();
    expect(state()).toMatchObject({ open: true, way: 'shortcut' });
  });

  it('hears from the status that the account is a Supporter, and that the budget behind it rests', async () => {
    const supporter = { until: '2999-01-01T00:00:00.000Z' };
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: false, supporter }));
    await checkAskAiAvailability();
    expect(useSupporter.getState().until).toBe(Date.parse(supporter.until));
    expect(useAskAiStore.getState().allowanceRestsUntil).toBeNull();
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: true, supporter }));
    await refreshAskAiStatus();
    expect(useAskAiStore.getState()).toMatchObject({
      resting: true,
      allowanceRestsUntil: Infinity,
    });
    // The rest of a maker with no time is not a rest of the budget behind the Supporters.
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: true, supporter: null }));
    await refreshAskAiStatus();
    expect(useAskAiStore.getState()).toMatchObject({
      resting: true,
      allowanceRestsUntil: null,
    });
  });

  it('hears from a refusal that the budget behind the Supporters rests, before the next status', () => {
    const supporter = { until: '2999-01-01T00:00:00.000Z' };
    noteSaid({ supporter });
    expect(useAskAiStore.getState().allowanceRestsUntil).toBeNull();
    noteSaid({ code: 'RESTING', supporter });
    expect(useAskAiStore.getState().allowanceRestsUntil).toBe(Infinity);
    const backAt = '2026-12-09T00:00:00.000Z';
    noteSaid({ code: 'RESTING', backAt, supporter });
    expect(useAskAiStore.getState().allowanceRestsUntil).toBe(Date.parse(backAt));
  });

  it('drops a status that was asked for before the refusal', async () => {
    const supporter = { until: '2999-01-01T00:00:00.000Z' };
    let answer = (_response: Response): void => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const older = refreshAskAiStatus();
    noteSaid({ code: 'RESTING', supporter });
    answer(Response.json({ enabled: true, resting: false, supporter }));
    await older;
    expect(useAskAiStore.getState().allowanceRestsUntil).toBe(Infinity);
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: false, supporter }));
    await refreshAskAiStatus();
    expect(useAskAiStore.getState().allowanceRestsUntil).toBeNull();
  });

  it.each([
    ['a maker with no time', { code: 'RESTING', supporter: null }],
    [
      'a Supporter with nothing left',
      {
        code: 'DAILY_LIMIT',
        supporter: { until: '2999-01-01T00:00:00.000Z', allowance: { usedPercent: 99, left: 0 } },
      },
    ],
    ['a question that broke', null],
  ])('does not take the refusal of %s for one', (_name, body) => {
    noteSaid(body);
    expect(useAskAiStore.getState().allowanceRestsUntil).toBeNull();
  });

  it('reads its own count again when a trace takes from a nearly used allowance', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ enabled: true, resting: false, supporter: null }))
    );
    await checkAskAiAvailability();
    const until = '2999-01-01T00:00:00.000Z';
    fetchMock.mockClear();
    noteSupporter({ supporter: { until } }, 'traces');
    expect(fetchMock).not.toHaveBeenCalled();
    noteSupporter({ supporter: { until, allowance: { usedPercent: 99, left: 0 } } }, 'traces');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps why the door takes no question and until when, from the status', async () => {
    const backAt = '2026-12-09T00:00:00.000Z';
    fetchMock.mockResolvedValue(Response.json({ enabled: true, resting: true, backAt }));
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({
      door: true,
      resting: true,
      rest: { own: false, limit: null, backAt: Date.parse(backAt) },
    });

    resetAskAiAvailability();
    fetchMock.mockResolvedValue(
      Response.json({ enabled: true, resting: false, limited: true, limit: 15, backAt })
    );
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({
      resting: true,
      rest: { own: true, limit: 15, backAt: Date.parse(backAt) },
    });

    resetAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({ resting: false, rest: null });
    serverDoor(true);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState()).toMatchObject({ resting: false, rest: null });
  });

  it('takes the credits from the status, but only while the menu with their price can show', async () => {
    const quick = { share: 50, open: true, standardADay: 15 };
    const credits = { onSale: true, left: 3, open: true };
    fetchMock.mockResolvedValue(Response.json({ enabled: true, quick, credits }));
    await checkAskAiAvailability();
    expect(useAskAiStore.getState().credits).toEqual(credits);
    for (const [trial, kept] of [
      ['now', { trial: 'now' }],
      ['signIn', { trial: 'signIn' }],
      ['later', {}],
    ] as const) {
      fetchMock.mockResolvedValue(
        Response.json({ enabled: true, quick, credits: { ...credits, trial } })
      );
      await refreshAskAiStatus();
      expect(useAskAiStore.getState().credits).toEqual({ ...credits, ...kept });
    }
    for (const status of [
      { enabled: true, credits },
      { enabled: true, quick },
      { enabled: true, quick, credits: { onSale: true, left: '3' } },
    ]) {
      resetAskAiAvailability();
      fetchMock.mockResolvedValue(Response.json(status));
      await checkAskAiAvailability();
      expect(useAskAiStore.getState().credits).toBeNull();
    }
  });

  it('keeps the free questions that are left, from the status and from an answer', async () => {
    const backAt = Date.now() + 60_000;
    const left = { standard: 2, quick: 50, until: new Date(backAt).toISOString() };
    const quick = { share: 50, open: true, standardADay: 15, quickADay: 50, left };
    fetchMock.mockResolvedValue(Response.json({ enabled: true, quick }));
    await checkAskAiAvailability();
    const kept = { standard: 2, quick: 50, until: backAt };
    expect(useAskAiStore.getState().quick).toEqual({ ...quick, left: kept });
    noteLeft({ ...kept, standard: 1 });
    expect(useAskAiStore.getState().quick?.left).toEqual({ ...kept, standard: 1 });
    useAskAiStore.setState({ quick: null });
    noteLeft(kept);
    expect(useAskAiStore.getState().quick).toBeNull();
  });

  it('opens Quick again with a new day or a question that came back, and not while its budget is spent', () => {
    const until = Date.now() + 60_000;
    const quick = { share: 50, standardADay: 15, quickADay: 50 };
    const opens = (open: boolean, before: number, now: FreeLeft): boolean | undefined => {
      const left = { standard: 9, quick: before, until };
      useAskAiStore.setState({ quick: { ...quick, open, left } });
      noteLeft(now);
      return useAskAiStore.getState().quick?.open;
    };
    const tomorrow = until + 86_400_000;
    expect(opens(false, 0, { standard: 14, quick: 50, until: tomorrow })).toBe(true);
    expect(opens(false, 7, { standard: 14, quick: 50, until: tomorrow })).toBe(true);
    expect(opens(false, 0, { standard: 9, quick: 1, until })).toBe(true);
    expect(opens(false, 7, { standard: 8, quick: 7, until })).toBe(false);
    // The status at the end of the answer closes it.
    expect(opens(true, 1, { standard: 9, quick: 0, until })).toBe(true);
  });

  it('ends the rest of the last day when a question counts again, and not the rest of all readers', () => {
    const quick = { share: 50, open: true, standardADay: 15, quickADay: 50, left: null };
    const until = Date.now() + 60_000;
    const left = { standard: 14, quick: 50, until };
    const after = (rest: Rest, next = left): boolean => {
      useAskAiStore.setState({ quick, resting: true, rest });
      noteLeft(next);
      return useAskAiStore.getState().resting;
    };
    expect(after({ own: true, limit: 15, backAt: Date.now() - 1 })).toBe(false);
    expect(after({ own: false, limit: null, backAt: Date.now() - 1 })).toBe(false);
    expect(after({ own: true, limit: 15, backAt: until })).toBe(false);
    expect(after({ own: true, limit: 15, backAt: until }, { ...left, standard: 0 })).toBe(true);
    expect(after({ own: false, limit: null, backAt: until })).toBe(true);
  });

  it('reads the credits again for another account, and shows none of the last one', async () => {
    const quick = { share: 50, open: true, standardADay: 15 };
    const status = (left: number) =>
      Response.json({ enabled: true, quick, credits: { onSale: true, left, open: true } });
    const signedIn = (userId: string) =>
      act(async () => {
        useSessionStore.setState({ status: 'authenticated', user: { userId } as SessionUser });
        await Promise.resolve();
      });
    fetchMock.mockImplementation(() => Promise.resolve(status(3)));
    await checkAskAiAvailability();
    // The status came with the cookie of this account already.
    await signedIn('a');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await signedIn('b');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useAskAiStore.getState().credits?.left).toBe(0);
    const ofB = answer;
    const again = refreshAskAiStatus();
    answer(status(7));
    await again;
    ofB(status(9));
    await act(() => Promise.resolve());
    expect(useAskAiStore.getState().credits?.left).toBe(7);
    useAskAiStore.setState({ credits: { onSale: true, left: 7, open: true, trial: 'now' } });
    const pending = refreshAskAiStatus();
    const ofLast = answer;
    // The read that follows the sign-out fails, so only the old answer arrives.
    fetchMock.mockRejectedValue(new TypeError('offline'));
    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    ofLast(status(7));
    await pending;
    expect(useAskAiStore.getState().credits).toEqual({ onSale: true, left: 0, open: true });
  });

  it('asks again when the account changes before the first answer', async () => {
    const quick = { share: 50, open: true, standardADay: 15 };
    const answers: ((response: Response) => void)[] = [];
    fetchMock.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    useSessionStore.setState({ status: 'authenticated', user: { userId: 'a' } as SessionUser });
    const checked = checkAskAiAvailability();
    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    expect(answers).toHaveLength(2);
    const status = (left: number) =>
      Response.json({ enabled: true, quick, credits: { onSale: true, left, open: true } });
    answers[0]?.(status(3));
    await checked;
    expect(useAskAiStore.getState()).toMatchObject({ available: true, credits: null });
    answers[1]?.(status(0));
    await vi.waitFor(() =>
      expect(useAskAiStore.getState().quick).toEqual({ ...quick, quickADay: null, left: null })
    );
    expect(useAskAiStore.getState().credits?.left).toBe(0);
  });

  it('names when it asked for the status, so a session that was asked for later keeps its word', async () => {
    vi.useFakeTimers({ now: 1000, toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    const a = { userId: 'a' } as SessionUser;
    useSessionStore.setState({ status: 'authenticated', user: a });
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const read = refreshAskAiStatus();
    vi.setSystemTime(2000);
    useSessionStore.setState({
      status: 'authenticated',
      user: { ...a, supporterOnSale: false, supporterAskedAt: 1500 },
    });
    vi.setSystemTime(3000);
    answer(Response.json({ enabled: true, supporter: null, supporterOnSale: true }));
    await read;
    expect(useSupporter.getState()).toMatchObject({ counts: true, sold: false });
  });

  it('offers a pass after the sign-out only when the status for no account says so', async () => {
    const quick = { share: 50, open: true, standardADay: 15 };
    const status = (supporterOnSale: boolean) =>
      Response.json({ enabled: true, quick, supporter: null, supporterOnSale });
    const staff = { userId: 'a', supporterOnSale: true } as SessionUser;
    const signOutTo = async (onSale: boolean): Promise<boolean> => {
      fetchMock.mockImplementation(() => Promise.resolve(status(true)));
      useSessionStore.setState({ status: 'authenticated', user: { ...staff } });
      await refreshAskAiStatus();
      expect(useSupporter.getState().sold).toBe(true);
      let answer: (response: Response) => void = () => undefined;
      fetchMock.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
      const asked = fetchMock.mock.calls.length;
      act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
      expect(fetchMock).toHaveBeenCalledTimes(asked + 1);
      expect(useSupporter.getState().sold).toBe(false);
      answer(status(onSale));
      await vi.waitFor(() => expect(useSupporter.getState().counts).toBe(true));
      await act(() => Promise.resolve());
      return useSupporter.getState().sold;
    };
    await checkAskAiAvailability();
    expect(await signOutTo(false)).toBe(false);
    expect(await signOutTo(true)).toBe(true);
  });

  it('asks nothing for another account while the server has no levels', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ enabled: true })));
    useSessionStore.setState({ status: 'authenticated', user: { userId: 'a' } as SessionUser });
    await checkAskAiAvailability();
    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stays off while the door is closed, and refuses to open', async () => {
    serverDoor(false);
    await checkAskAiAvailability();
    expect(useAskAiStore.getState().available).toBe(false);
    useAskAiStore.getState().setOpen(true);
    useAskAiStore.getState().focusQuestion();
    expect(useAskAiStore.getState().open).toBe(false);
  });

  it('keeps how the text of the question field started until the field is empty', async () => {
    const store = useAskAiStore.getState();
    const origin = () => useAskAiStore.getState().draftOrigin;
    store.prefill('My bin is too large.', 'warning');
    store.setDraft('My bin is too large. Split it?');
    expect(origin()).toEqual({ from: 'warning' });
    store.setDraft('');
    store.setDraft('Mine');
    expect(origin()).toBeNull();
    store.setDraft('');

    serverDoor(true);
    await checkAskAiAvailability();
    useAskAiStore.getState().send({ text: 'Scoop: larger?', part: null }, 'part');
    const { outgoing, hold } = useAskAiStore.getState();
    expect(outgoing?.way).toBe('part');
    if (outgoing) hold(outgoing);
    expect(origin()).toEqual({ from: 'part' });
    useAskAiStore.getState().setDraft('');
  });

  it('drops a scan that waits for the question field when Ask AI goes off', async () => {
    serverDoor(true);
    await checkAskAiAvailability();
    const scan = {
      file: new Blob(['scan']),
      scene: { shapes: [], units: 'mm' as const, card: null, grid: null, reference: null },
      width: 1280,
      height: 960,
    };
    useAskAiStore.setState({ scan });
    useSettingsStore.getState().updateSetting('showAskAi', false);
    expect(useAskAiStore.getState().scan).toBeNull();
  });
});
