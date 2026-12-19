import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { helpJumpEventName, whenJumpReady } from './helpJumpDispatcher';
import { useHelpJumpReady } from './useHelpJumpReady';

function Listener({ onJump }: { readonly onJump: () => void }) {
  useEffect(() => {
    const name = helpJumpEventName('baseplate:print-settings');
    window.addEventListener(name, onJump);
    return () => window.removeEventListener(name, onJump);
  }, [onJump]);
  return null;
}

function Panel({ children }: { readonly children: ReactNode }) {
  useHelpJumpReady('baseplate');
  return <div>{children}</div>;
}

describe('useHelpJumpReady', () => {
  it('marks the tool ready after the jump listeners inside its panel are in place', async () => {
    const onJump = vi.fn();
    const ready = whenJumpReady('baseplate', 1000).then((landed) => {
      window.dispatchEvent(new CustomEvent(helpJumpEventName('baseplate:print-settings')));
      return landed;
    });
    const view = render(
      <Panel>
        <Listener onJump={onJump} />
      </Panel>
    );
    expect(await ready).toBe(true);
    expect(onJump).toHaveBeenCalledTimes(1);

    view.unmount();
    vi.useFakeTimers();
    const gone = whenJumpReady('baseplate', 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(gone).resolves.toBe(false);
    vi.useRealTimers();
  });
});
