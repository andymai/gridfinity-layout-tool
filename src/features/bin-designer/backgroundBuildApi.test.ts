import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeManager } from '@/shared/generation/bridge';
import { buildInBackground } from './backgroundBuildApi';
import { useDesignerStore } from './store/designer';
import type { GenerationStatus } from './types';
import { _resetBridgeLease, acquireBridgeLease } from './utils/bridgeLease';
import { hostBuilds } from './utils/buildHost';

const setLiveStatus = (status: GenerationStatus): void =>
  useDesignerStore.setState(({ generation }) => ({ generation: { ...generation, status } }));

const useBridge = (name: string): void => {
  vi.spyOn(bridgeManager, 'acquire').mockResolvedValue({ name } as never);
};
const always = (): boolean => true;

describe('buildInBackground', () => {
  beforeEach(() => {
    _resetBridgeLease();
    vi.spyOn(bridgeManager, 'release').mockReturnValue();
    useBridge('first');
  });
  afterEach(() => setLiveStatus('idle'));

  it('ends its wait when a cancelled live build leaves the status at generating', async () => {
    vi.useFakeTimers();
    setLiveStatus('generating');
    const ended = vi.fn();
    void buildInBackground(always, async () => 'built').then(ended);
    await vi.advanceTimersByTimeAsync(20_000);
    vi.useRealTimers();
    expect(ended).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it.each(['planner', 'closed', 'designer'])('sends after the wait or not: %s', async (page) => {
    const held = await acquireBridgeLease('background');
    const wanted = vi.fn(() => true);
    const built = buildInBackground(wanted, async (bridge) => bridge);
    await new Promise((resolve) => setTimeout(resolve, 5));
    useBridge('second');
    wanted.mockReturnValue(page !== 'closed');
    const leave = page === 'designer' ? hostBuilds() : undefined;
    held?.release();
    expect(await built).toEqual(page === 'planner' ? { name: 'second' } : undefined);
    leave?.();
  });

  it('does not count a cancel as a failure', async () => {
    const fail = (message: string) =>
      buildInBackground(always, () => Promise.reject(new Error(message)));
    expect(await fail('Generation cancelled')).toBeUndefined();
    await expect(fail('timed out')).rejects.toThrow('timed out');
  });
});
