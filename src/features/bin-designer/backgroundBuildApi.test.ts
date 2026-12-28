import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildInBackground } from './backgroundBuildApi';
import { useDesignerStore } from './store/designer';
import type { GenerationStatus } from './types';
import { _resetBridgeLease } from './utils/bridgeLease';

function setLiveStatus(status: GenerationStatus): void {
  const { generation } = useDesignerStore.getState();
  useDesignerStore.setState({ generation: { ...generation, status } });
}

const cancelled = (): Error => new Error('Generation cancelled');

describe('buildInBackground', () => {
  beforeEach(() => {
    _resetBridgeLease();
    setLiveStatus('idle');
  });
  afterEach(() => setLiveStatus('idle'));

  it('runs again after a live build that took the bridge from it', async () => {
    const build = vi.fn(async () => 'built');
    build.mockImplementationOnce(async () => {
      setLiveStatus('generating');
      throw cancelled();
    });

    const result = buildInBackground(build);
    await vi.waitFor(() => expect(build).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(build).toHaveBeenCalledTimes(1);

    setLiveStatus('complete');
    await expect(result).resolves.toBe('built');
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('does not run again after a cancel with no live build', async () => {
    const build = vi.fn(() => Promise.reject(cancelled()));
    await expect(buildInBackground(build)).rejects.toThrow('Generation cancelled');
    expect(build).toHaveBeenCalledTimes(1);
  });
});
