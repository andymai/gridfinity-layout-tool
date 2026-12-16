import { describe, expect, it, vi } from 'vitest';
import { buildsHosted, hostBuilds, onBuildsUnhosted } from './buildHost';

describe('the designer that hosts builds', () => {
  it('tells its listeners when the last designer unmounts, once', () => {
    const listener = vi.fn();
    const stop = onBuildsUnhosted(listener);
    expect(buildsHosted()).toBe(false);
    const first = hostBuilds();
    const second = hostBuilds();
    first();
    first();
    expect(buildsHosted()).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    second();
    expect(buildsHosted()).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
    stop();
    hostBuilds()();
    expect(listener).toHaveBeenCalledOnce();
  });
});
