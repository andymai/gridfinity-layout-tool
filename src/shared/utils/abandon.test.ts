import { describe, expect, it } from 'vitest';
import { ABANDONED_MESSAGE, abandon } from './abandon';

describe('abandon', () => {
  it('aborts with an AbortError that carries the fixed message', () => {
    const controller = new AbortController();
    abandon(controller);
    expect(controller.signal.aborted).toBe(true);
    const reason = controller.signal.reason as DOMException;
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason.name).toBe('AbortError');
    expect(reason.message).toBe(ABANDONED_MESSAGE);
  });

  it('rejects a fetch on the signal with that same reason', async () => {
    const controller = new AbortController();
    abandon(controller);
    const err: unknown = await fetch('http://127.0.0.1:9/', { signal: controller.signal }).catch(
      (e: unknown) => e
    );
    expect(err).toBe(controller.signal.reason);
  });
});
