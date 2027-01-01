// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import {
  covers,
  forgetSupporter,
  noteSupporter,
  supporterNoteFor,
  useSupporter,
  useSupporterNow,
} from './supporterStore';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const UNTIL = '2027-01-20T12:00:00.000Z';
const MORE = '2027-01-10T14:00:00.000Z';
const user = (userId: string) => ({ userId, provider: 'google' as const, email: `${userId}@x.y` });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  forgetSupporter();
  useSessionStore.setState({ status: 'authenticated', user: user('a') });
});
afterEach(() => vi.useRealTimers());

describe('noteSupporter', () => {
  it('leaves everything as it was for a server that still sells credits', () => {
    noteSupporter({ enabled: true }, 'traces');
    expect(useSupporter.getState()).toMatchObject({
      counts: false,
      sold: false,
      until: null,
      freeTraces: null,
    });
  });

  it('tells a Supporter from an account with no time', () => {
    noteSupporter({ supporter: null }, 'questions');
    expect(useSupporter.getState()).toMatchObject({ counts: true, until: null });
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    expect(useSupporter.getState()).toMatchObject({ counts: true, until: Date.parse(UNTIL) });
    // A read that failed on the server names nothing, and says nothing of the time either.
    noteSupporter({ enabled: true }, 'questions');
    expect(useSupporter.getState().until).toBe(Date.parse(UNTIL));
  });

  it('sells time only while the server says that this asker can buy it', () => {
    const sold = (body: object): boolean => {
      noteSupporter(body, 'questions');
      return useSupporter.getState().sold;
    };
    expect(sold({ supporter: null })).toBe(false);
    expect(sold({ supporter: null, supporterOnSale: true })).toBe(true);
    // A refusal names the time of the account, and nothing of the sale.
    expect(sold({ code: 'SUPPORTERS_ONLY', supporter: null })).toBe(true);
    expect(sold({ supporter: { until: UNTIL }, supporterOnSale: false })).toBe(false);
    expect(sold({ supporterOnSale: true })).toBe(false);
  });

  it('keeps one notice of the allowance for both units, and forgets it once it is quiet', () => {
    const allowance = { usedPercent: 85, left: 5, moreAt: MORE };
    noteSupporter({ supporter: { until: UNTIL, allowance } }, 'traces');
    expect(useSupporter.getState().traces).toEqual({ left: 5, moreAt: Date.parse(MORE) });
    // Five traces are 20 parts, and a question takes 7. The sixth trace makes 24: a third question.
    expect(useSupporter.getState().questions).toEqual({ left: 2, moreAt: Date.parse(MORE) });
    noteSupporter(
      { supporter: { until: UNTIL, allowance: { usedPercent: 85, left: 3, moreAt: MORE } } },
      'questions'
    );
    expect(useSupporter.getState().questions).toEqual({ left: 3, moreAt: Date.parse(MORE) });
    // The fourth question makes 28 parts, which are seven traces.
    expect(useSupporter.getState().traces).toEqual({ left: 5, moreAt: Date.parse(MORE) });
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    expect(useSupporter.getState()).toMatchObject({ traces: null, questions: null });
  });

  it('never names more of the other unit than the allowance pays for', () => {
    const other = (left: number, unit: 'traces' | 'questions'): number | undefined => {
      noteSupporter({ supporter: { until: UNTIL, allowance: { usedPercent: 90, left } } }, unit);
      return useSupporter.getState()[unit === 'traces' ? 'questions' : 'traces']?.left;
    };
    expect([0, 1, 2, 3, 4, 7].map((left) => other(left, 'traces'))).toEqual([0, 0, 1, 1, 2, 4]);
    expect([0, 1, 2, 4].map((left) => other(left, 'questions'))).toEqual([0, 1, 3, 7]);
  });

  it('keeps that a membership gives the time, and when a Ko-fi gift landed', () => {
    const kofiAt = '2027-01-09T12:00:00.000Z';
    noteSupporter({ supporter: { until: UNTIL, member: true, kofiAt } }, 'questions');
    expect(useSupporter.getState()).toMatchObject({ member: true, kofiAt: Date.parse(kofiAt) });
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    expect(useSupporter.getState()).toMatchObject({ member: false, kofiAt: null });
    for (const supporter of [
      { until: UNTIL, member: 'yes', kofiAt: 'lately' },
      { until: UNTIL, member: 1, kofiAt: 7 },
    ]) {
      noteSupporter({ supporter }, 'questions');
      expect(useSupporter.getState()).toMatchObject({ member: false, kofiAt: null });
    }
  });

  it('keeps the end of the bought days, which is the last day with nothing else', () => {
    const bought = '2027-01-12T12:00:00.000Z';
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    expect(useSupporter.getState().boughtUntil).toBe(Date.parse(UNTIL));
    noteSupporter({ supporter: { until: UNTIL, member: true } }, 'questions');
    expect(useSupporter.getState().boughtUntil).toBeNull();
    noteSupporter({ supporter: { until: UNTIL, member: true, boughtUntil: bought } }, 'questions');
    expect(useSupporter.getState().boughtUntil).toBe(Date.parse(bought));
    noteSupporter({ supporter: { until: UNTIL, noEnd: true } }, 'questions');
    expect(useSupporter.getState().boughtUntil).toBeNull();
    noteSupporter({ supporter: null }, 'questions');
    expect(useSupporter.getState().boughtUntil).toBeNull();
  });

  it('keeps that a Supporter has no end', () => {
    noteSupporter({ supporter: { until: UNTIL, noEnd: true } }, 'questions');
    expect(useSupporter.getState()).toMatchObject({ until: Date.parse(UNTIL), noEnd: true });
    for (const noEnd of [undefined, false, 'yes', 1]) {
      noteSupporter({ supporter: { until: UNTIL, noEnd } }, 'questions');
      expect(useSupporter.getState().noEnd).toBe(false);
    }
  });

  describe('from the session', () => {
    const kofiAt = '2027-01-09T12:00:00.000Z';
    const signIn = (supporter?: unknown, userId = 'a'): void =>
      useSessionStore.setState({
        status: 'authenticated',
        user: { ...user(userId), ...(supporter === undefined ? {} : { supporter }) },
      });

    it('keeps the time, the member and the gift that the session names', () => {
      signIn({ until: UNTIL, member: true, kofiAt });
      expect(useSupporter.getState()).toMatchObject({
        until: Date.parse(UNTIL),
        member: true,
        noEnd: false,
        kofiAt: Date.parse(kofiAt),
      });
      signIn({ until: UNTIL, noEnd: true });
      expect(useSupporter.getState()).toMatchObject({ member: false, noEnd: true, kofiAt: null });
    });

    it('keeps what an AI answer told of the allowance, the free traces and the sale', () => {
      const allowance = { usedPercent: 90, left: 2, moreAt: MORE };
      const free = { freeTraces: { left: 1, backAt: null } };
      noteSupporter(
        { supporter: { until: UNTIL, allowance }, supporterOnSale: true, ...free },
        'traces'
      );
      signIn({ until: UNTIL, kofiAt });
      expect(useSupporter.getState()).toMatchObject({
        counts: true,
        sold: true,
        traces: { left: 2, moreAt: Date.parse(MORE) },
        freeTraces: { left: 1, backAt: null },
        kofiAt: Date.parse(kofiAt),
      });
    });

    it('ends the time and what was left of it when the session says that the account is none', () => {
      noteSupporter(
        { supporter: { until: UNTIL, allowance: { usedPercent: 90, left: 2 } } },
        'traces'
      );
      signIn(null);
      expect(useSupporter.getState()).toMatchObject({ until: null, traces: null, questions: null });
    });

    it('drops a read of the session that was asked for before a newer answer came', () => {
      const asked = (supporter: unknown, supporterAskedAt: number): void =>
        useSessionStore.setState({
          status: 'authenticated',
          user: { ...user('a'), supporter, supporterAskedAt },
        });
      noteSupporter({ supporter: { until: UNTIL } }, 'questions');
      asked(null, NOW - 1);
      asked({ until: MORE }, NOW - 1);
      expect(useSupporter.getState().until).toBe(Date.parse(UNTIL));
      asked({ until: MORE }, NOW);
      expect(useSupporter.getState().until).toBe(Date.parse(MORE));
    });

    describe('with whether a pass is on sale', () => {
      const sale = (supporterOnSale: boolean | undefined, more: object = {}): void =>
        useSessionStore.setState({
          status: 'authenticated',
          user: {
            ...user('a'),
            ...(supporterOnSale === undefined ? {} : { supporterOnSale }),
            ...more,
          },
        });

      it('takes it with no AI answer, also when the session names no time', () => {
        sale(true);
        expect(useSupporter.getState()).toMatchObject({ sold: true, counts: false, until: null });
        sale(false, { supporter: null });
        expect(useSupporter.getState().sold).toBe(false);
        sale(true, { supporter: { until: UNTIL } });
        expect(useSupporter.getState()).toMatchObject({ sold: true, until: Date.parse(UNTIL) });
      });

      it('keeps what is known when the session does not say', () => {
        noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
        sale(undefined, { supporter: null });
        expect(useSupporter.getState().sold).toBe(true);
      });

      it('lets the newer of the two answers win, whichever it is', () => {
        noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
        sale(false, { supporterAskedAt: NOW - 1 });
        expect(useSupporter.getState().sold).toBe(true);
        sale(false, { supporterAskedAt: NOW });
        expect(useSupporter.getState().sold).toBe(false);
        noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
        expect(useSupporter.getState().sold).toBe(true);
      });

      it('takes a session that was asked for after a slow answer, which arrived first', () => {
        noteSupporter({ supporter: null, supporterOnSale: true }, 'questions', NOW - 10);
        sale(false, { supporter: { until: UNTIL }, supporterAskedAt: NOW - 5 });
        expect(useSupporter.getState()).toMatchObject({ sold: false, until: Date.parse(UNTIL) });
      });

      it('keeps a session against a slow answer that was asked for before it and arrives last', () => {
        sale(false, { supporter: { until: UNTIL }, supporterAskedAt: NOW - 5 });
        const allowance = { usedPercent: 90, left: 2 };
        supporterNoteFor(
          'questions',
          NOW - 10
        )({
          supporter: { until: MORE, allowance },
          supporterOnSale: true,
        });
        expect(useSupporter.getState()).toMatchObject({
          sold: false,
          until: Date.parse(UNTIL),
          // Only an AI answer tells of these.
          counts: true,
          questions: { left: 2 },
        });
      });

      it('keeps the pass of an answer that was asked for after the session, whichever arrives first', () => {
        const paid = { supporter: { until: UNTIL }, supporterOnSale: true };
        sale(false, { supporter: null, supporterAskedAt: NOW - 5 });
        noteSupporter(paid, 'traces', NOW - 1);
        expect(useSupporter.getState()).toMatchObject({ sold: true, until: Date.parse(UNTIL) });
        forgetSupporter();
        noteSupporter(paid, 'traces', NOW - 1);
        sale(false, { supporter: null, supporterAskedAt: NOW - 5 });
        expect(useSupporter.getState()).toMatchObject({ sold: true, until: Date.parse(UNTIL) });
      });

      it('takes an answer with no time of asking as asked when it arrives, as the end of a stream is', () => {
        sale(false, { supporter: { until: UNTIL }, supporterAskedAt: NOW });
        vi.setSystemTime(NOW + 1);
        noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
        expect(useSupporter.getState()).toMatchObject({ sold: true, until: null });
        sale(false, { supporter: { until: UNTIL }, supporterAskedAt: NOW });
        expect(useSupporter.getState()).toMatchObject({ sold: true, until: null });
      });

      it('takes each of the two from the newest answer that names it', () => {
        noteSupporter({ supporter: { until: UNTIL } }, 'questions', NOW - 10);
        // This read of the session could not tell the time.
        sale(true, { supporterAskedAt: NOW - 5 });
        noteSupporter({ supporter: { until: MORE }, supporterOnSale: false }, 'questions', NOW - 7);
        expect(useSupporter.getState()).toMatchObject({ sold: true, until: Date.parse(MORE) });
      });

      it('offers nothing after the sign-out that only the account was told of', () => {
        sale(true);
        useSessionStore.setState({ status: 'anonymous', user: null });
        expect(useSupporter.getState().sold).toBe(false);
      });

      it('offers a pass again when an answer with no account says that it is on sale', () => {
        sale(true);
        useSessionStore.setState({ status: 'anonymous', user: null });
        noteSupporter({ supporter: null, supporterOnSale: true }, 'questions', NOW - 1);
        expect(useSupporter.getState().sold).toBe(true);
      });

      it('takes the sale of the next account from its own session', () => {
        sale(true);
        useSessionStore.setState({
          status: 'authenticated',
          user: { ...user('b'), supporterOnSale: false, supporterAskedAt: NOW - 1 },
        });
        expect(useSupporter.getState().sold).toBe(false);
        useSessionStore.setState({
          status: 'authenticated',
          user: { ...user('c'), supporterOnSale: true, supporterAskedAt: NOW - 2 },
        });
        expect(useSupporter.getState().sold).toBe(true);
      });
    });

    it('takes an older read of the session for another account', () => {
      noteSupporter({ supporter: { until: UNTIL } }, 'questions');
      useSessionStore.setState({
        status: 'authenticated',
        user: { ...user('b'), supporter: { until: MORE }, supporterAskedAt: NOW - 1 },
      });
      expect(useSupporter.getState().until).toBe(Date.parse(MORE));
    });

    it('says nothing of a server that still sells credits, and reads no unknown shape', () => {
      noteSupporter({ supporter: { until: UNTIL } }, 'questions');
      signIn();
      signIn({ until: 'soon' });
      signIn(7);
      expect(useSupporter.getState().until).toBe(Date.parse(UNTIL));
      forgetSupporter();
      signIn({ until: UNTIL });
      // Only an AI answer says that the server counts free traces and Supporter time.
      expect(useSupporter.getState().counts).toBe(false);
    });

    it('takes the time of the new account when the browser changes to it', () => {
      signIn({ until: UNTIL, member: true });
      signIn({ until: MORE }, 'b');
      expect(useSupporter.getState()).toMatchObject({ until: Date.parse(MORE), member: false });
      signIn(null, 'c');
      expect(useSupporter.getState().until).toBeNull();
    });
  });

  it('forgets the membership and the gift of another account', () => {
    const supporter = { until: UNTIL, member: true, kofiAt: '2027-01-09T12:00:00.000Z' };
    noteSupporter({ supporter }, 'questions');
    useSessionStore.setState({ status: 'authenticated', user: user('b') });
    expect(useSupporter.getState()).toMatchObject({ until: null, member: false, kofiAt: null });
  });

  it('keeps the free traces that a trace answer names', () => {
    noteSupporter({ supporter: null, freeTraces: { left: 2, backAt: null } }, 'traces');
    expect(useSupporter.getState().freeTraces).toEqual({ left: 2, backAt: null });
    noteSupporter({ supporter: null, freeTraces: { left: 0, backAt: MORE } }, 'traces');
    expect(useSupporter.getState().freeTraces).toEqual({ left: 0, backAt: Date.parse(MORE) });
    noteSupporter({ supporter: null }, 'questions');
    expect(useSupporter.getState().freeTraces).toEqual({ left: 0, backAt: Date.parse(MORE) });
  });

  it('ignores a shape that it does not know', () => {
    for (const body of [null, 'x', { supporter: 7 }, { supporter: { until: 'soon' } }]) {
      noteSupporter(body, 'traces');
    }
    expect(useSupporter.getState()).toMatchObject({ counts: false, until: null });
  });

  it('forgets the time, the counts and the sale of another account', () => {
    const free = { freeTraces: { left: 0, backAt: MORE } };
    noteSupporter({ supporter: { until: UNTIL }, supporterOnSale: true, ...free }, 'traces');
    useSessionStore.setState({ status: 'anonymous', user: null });
    expect(useSupporter.getState()).toMatchObject({
      counts: true,
      sold: false,
      until: null,
      freeTraces: null,
    });
  });

  it('keeps them when the first read of the session names the account', () => {
    useSessionStore.setState({ status: 'unknown', user: null });
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    useSessionStore.setState({ status: 'authenticated', user: user('a') });
    expect(useSupporter.getState().until).toBe(Date.parse(UNTIL));
  });
});

describe('covers', () => {
  it('pays while the time runs and enough is left', () => {
    noteSupporter({ supporter: null }, 'traces');
    expect(covers('traces')).toBe(false);
    noteSupporter({ supporter: { until: UNTIL } }, 'traces');
    expect(covers('traces')).toBe(true);
    noteSupporter(
      { supporter: { until: UNTIL, allowance: { usedPercent: 98, left: 2, moreAt: MORE } } },
      'questions'
    );
    expect(covers('questions')).toBe(true);
    expect(covers('questions', 3)).toBe(false);
  });

  it('pays for one more once the refill has brought it', () => {
    noteSupporter(
      { supporter: { until: UNTIL, allowance: { usedPercent: 99, left: 0, moreAt: MORE } } },
      'traces'
    );
    expect(covers('traces')).toBe(false);
    vi.setSystemTime(Date.parse(MORE) + 1);
    expect(covers('traces')).toBe(true);
    vi.setSystemTime(Date.parse(UNTIL) + 1);
    expect(covers('traces')).toBe(false);
  });

  it('pays for no question after a trace told that the allowance is used, and the reverse', () => {
    const used = { usedPercent: 99, left: 0, moreAt: MORE };
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    noteSupporter({ supporter: { until: UNTIL, allowance: used } }, 'traces');
    expect(covers('questions')).toBe(false);
    // The refill that pays for a trace pays for no question yet.
    vi.setSystemTime(Date.parse(MORE) + 1);
    expect(covers('traces')).toBe(true);
    expect(covers('questions')).toBe(false);

    vi.setSystemTime(NOW);
    noteSupporter({ supporter: { until: UNTIL } }, 'traces');
    noteSupporter({ supporter: { until: UNTIL, allowance: used } }, 'questions');
    expect(covers('traces')).toBe(false);
    vi.setSystemTime(Date.parse(MORE) + 1);
    expect(covers('traces')).toBe(true);
  });

  it('pays again for both once a newer answer of either endpoint has no notice', () => {
    const used = { usedPercent: 99, left: 0 };
    noteSupporter({ supporter: { until: UNTIL, allowance: used } }, 'traces');
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    expect(covers('traces')).toBe(true);
    expect(covers('questions')).toBe(true);
  });
});
describe('useSupporterNow', () => {
  it.each(['traces', 'questions'] as const)(
    'tells the reader of %s of a notice that the other endpoint got',
    (unit) => {
      const from = unit === 'traces' ? 'questions' : 'traces';
      noteSupporter({ supporter: { until: UNTIL, allowance: { usedPercent: 99, left: 0 } } }, from);
      const { result } = renderHook(() => useSupporterNow(unit));
      expect(result.current).toMatchObject({ low: { left: 0, moreAt: null }, covered: false });
    }
  );

  it('ends by itself when the time is over', () => {
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    const { result } = renderHook(() => useSupporterNow('questions'));
    const none = { counts: true, sold: false, low: null };
    expect(result.current).toEqual({ ...none, until: Date.parse(UNTIL), covered: true });
    act(() => {
      vi.advanceTimersByTime(Date.parse(UNTIL) - NOW + 2000);
    });
    expect(result.current).toEqual({ ...none, until: null, covered: false });
  });

  it('gives what is left from the notice of the server on', () => {
    noteSupporter(
      { supporter: { until: UNTIL, allowance: { usedPercent: 99, left: 0, moreAt: MORE } } },
      'questions'
    );
    const { result } = renderHook(() => useSupporterNow('questions'));
    expect(result.current).toMatchObject({
      low: { left: 0, moreAt: Date.parse(MORE) },
      covered: false,
    });
    act(() => {
      vi.advanceTimersByTime(Date.parse(MORE) - NOW + 2000);
    });
    expect(result.current).toMatchObject({ low: { left: 1, moreAt: null }, covered: true });
  });
});
