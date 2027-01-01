import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepLowered, levelRound, quickShare, turnLevelSchema } from './levels.js';
import type { Level, StepUp, TakeStepUp, TurnLevel } from './levels.js';

afterEach(() => vi.unstubAllEnvs());

describe('the share of chats that start on Quick', () => {
  it('is off without a whole percent, and 0 keeps Quick on for the readers who pick it', () => {
    for (const value of ['', ' ', '-1', '101', '12.5', 'half']) {
      vi.stubEnv('ASK_AI_QUICK_SHARE', value);
      expect(quickShare()).toBeNull();
    }
    for (const share of [0, 50, 100]) {
      vi.stubEnv('ASK_AI_QUICK_SHARE', String(share));
      expect(quickShare()).toBe(share);
    }
  });
});

describe('a Deep question that went lower', () => {
  const lowered = { from: 'deep' as const, until: '2027-01-01T08:00:00.000Z' };

  it('keeps that fact on a level that a later round names', () => {
    const first: TurnLevel = { on: 'standard', lowered };
    expect(keepLowered({ on: 'quick' }, first)).toEqual({ on: 'quick', lowered });
    expect(keepLowered({ on: 'standard', stepUp: 'refused' }, first)).toEqual({
      on: 'standard',
      stepUp: 'refused',
      lowered,
    });
    // A round with Quick off names no level, and the turn's own level carries the fact.
    expect(keepLowered(undefined, first)).toEqual(first);
    expect(keepLowered(undefined, { on: 'standard' })).toBeUndefined();
    expect(keepLowered({ on: 'quick' }, { on: 'standard' })).toEqual({ on: 'quick' });
    expect(keepLowered({ on: 'quick' }, undefined)).toEqual({ on: 'quick' });
  });

  it('reads the fact with or without a time, and from Deep only', () => {
    expect(turnLevelSchema.parse({ on: 'standard', lowered })).toEqual({ on: 'standard', lowered });
    expect(turnLevelSchema.parse({ on: 'quick', lowered: { from: 'deep' } })).toEqual({
      on: 'quick',
      lowered: { from: 'deep' },
    });
    expect(turnLevelSchema.safeParse({ on: 'quick', lowered: { from: 'standard' } }).success).toBe(
      false
    );
    expect(
      turnLevelSchema.safeParse({ on: 'quick', lowered: { from: 'deep', until: 'soon' } }).success
    ).toBe(false);
  });
});

describe('a round on a level', () => {
  /** Each level gives its answer, refuses for money (null), or fails. */
  function runner(
    answers: Partial<Record<Level, string | null | Error>>,
    gaveUp: StepUp | null = null
  ) {
    const ran: Level[] = [];
    const giveBack = vi.fn(() => Promise.resolve());
    return {
      ran,
      giveBack,
      run: ({ on }: TurnLevel, started?: () => void) => {
        ran.push(on);
        const answer = answers[on] ?? null;
        if (answer !== null) started?.();
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
      gaveUp: () => gaveUp,
      takeStepUp: vi.fn<TakeStepUp>(() => Promise.resolve(giveBack)),
      canRedo: () => answers.quick instanceof Error && answers.quick.message === 'before the start',
      redo: vi.fn(),
      drop: vi.fn(),
    };
  }

  it('stays on Quick for a round that Quick finishes', async () => {
    const quick = runner({ quick: 'q', standard: 's' });
    expect(await levelRound({ on: 'quick' }, quick)).toEqual({
      result: 'q',
      level: { on: 'quick' },
    });
    expect(quick.ran).toEqual(['quick']);
    expect(quick.redo).not.toHaveBeenCalled();
  });

  it('goes to Standard with the reason when Quick gives up, and hands over the billed round', async () => {
    const quick = runner({ quick: 'q', standard: 's' }, 'cutouts');
    expect(await levelRound({ on: 'quick' }, quick)).toEqual({
      result: 's',
      level: { on: 'standard', stepUp: 'cutouts' },
    });
    expect(quick.redo).toHaveBeenCalledWith('q');
    expect(quick.drop).toHaveBeenCalledWith('q');
    expect(quick.giveBack).not.toHaveBeenCalled();
  });

  it('hands over the billed round of Quick also when Standard then fails', async () => {
    const failure = new Error('in the middle');
    const quick = runner({ quick: 'q', standard: failure }, 'cutouts');
    await expect(levelRound({ on: 'quick' }, quick)).rejects.toBe(failure);
    expect(quick.drop).toHaveBeenCalledWith('q');
  });

  it('keeps what Quick made when the asker has no step up left, and takes none without a reason', async () => {
    const quick = runner({ quick: 'q', standard: 's' }, 'cutouts');
    quick.takeStepUp.mockResolvedValue(null);
    expect(await levelRound({ on: 'quick' }, quick)).toEqual({
      result: 'q',
      level: { on: 'quick' },
    });
    expect(quick.ran).toEqual(['quick']);
    expect(quick.redo).not.toHaveBeenCalled();
    expect(quick.drop).not.toHaveBeenCalled();
    const fine = runner({ quick: 'q', standard: 's' });
    await levelRound({ on: 'quick' }, fine);
    expect(fine.takeStepUp).not.toHaveBeenCalled();
  });

  it('keeps what Quick made when Standard has no money, and gives the step up back', async () => {
    const quick = runner({ quick: 'q', standard: null }, 'cutouts');
    expect(await levelRound({ on: 'quick' }, quick)).toEqual({
      result: 'q',
      level: { on: 'quick' },
    });
    expect(quick.drop).not.toHaveBeenCalled();
    expect(quick.giveBack).toHaveBeenCalledOnce();
  });

  it('ends a question that the reader moved to Standard when Standard has no money', async () => {
    const asked = { on: 'standard', stepUp: 'asked' } as const;
    const standard = runner({ quick: 'q', standard: null });
    expect(await levelRound(asked, standard)).toEqual({ result: null, level: asked });
    expect(standard.ran).toEqual(['standard']);
  });

  it('hands a round to the other level when its own has no money', async () => {
    expect(
      await levelRound({ on: 'quick' }, runner({ quick: null, standard: 's' }, 'cutouts'))
    ).toEqual({ result: 's', level: { on: 'standard' } });
    // The answer is no longer from a step up.
    expect(
      await levelRound(
        { on: 'standard', stepUp: 'refused' },
        runner({ quick: 'q', standard: null }, 'cutouts')
      )
    ).toEqual({ result: 'q', level: { on: 'quick' } });
    const empty = await levelRound({ on: 'standard' }, runner({ quick: null, standard: null }));
    expect(empty.result).toBeNull();
  });

  it('runs a round of Quick on Standard when it failed before its start, and only then', async () => {
    const early = new Error('before the start');
    expect(await levelRound({ on: 'quick' }, runner({ quick: early, standard: 's' }))).toEqual({
      result: 's',
      level: { on: 'standard', stepUp: 'failed' },
    });
    await expect(
      levelRound({ on: 'quick' }, runner({ quick: early, standard: null }))
    ).rejects.toBe(early);
    const late = new Error('in the middle');
    const stopped = runner({ quick: late, standard: 's' });
    await expect(levelRound({ on: 'quick' }, stopped)).rejects.toBe(late);
    expect(stopped.ran).toEqual(['quick']);
  });
});
