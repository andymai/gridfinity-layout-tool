import { act, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkServerTraceDoor, useServerTrace } from './serverTraceConsent';
import { useServerTraceUpload, useServerTraceWake } from './useServerTraceWake';

const server = vi.hoisted(() => ({ on: true }));

const warm = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./serverTrace', () => ({ warmServerTrace: warm }));

vi.mock('./serverTraceConsent', async () => {
  const { create } = await import('zustand');
  const store = create<{ answer: 'allowed' | 'declined' | null; door: boolean | null }>(() => ({
    answer: null,
    door: null,
  }));
  return {
    useServerTrace: store,
    // As in production, the door's answer reaches the store after a round trip.
    checkServerTraceDoor: vi.fn(async () => {
      await Promise.resolve();
      store.setState({ door: server.on });
      return server.on;
    }),
  };
});

function Line() {
  return <p>{useServerTraceUpload() ? 'server' : 'device'}</p>;
}

beforeEach(() => {
  server.on = true;
  useServerTrace.setState({ answer: null, door: null });
  vi.mocked(checkServerTraceDoor).mockClear();
});

describe('useServerTraceWake', () => {
  it('wakes the trace server once, when the scan opens', () => {
    warm.mockClear();
    const { rerender } = renderHook(() => useServerTraceWake());
    rerender();
    expect(warm).toHaveBeenCalledTimes(1);
  });
});

describe('useServerTraceUpload', () => {
  it('asks the server nothing, and says the photo stays, without Always', async () => {
    render(<Line />);
    await act(async () => {});
    expect(screen.getByText('device')).toBeInTheDocument();
    expect(checkServerTraceDoor).not.toHaveBeenCalled();
  });

  it('says the photo goes with Always, also before the server answers', async () => {
    useServerTrace.setState({ answer: 'allowed' });
    render(<Line />);
    expect(screen.getByText('server')).toBeInTheDocument();
    await act(async () => {});
    expect(checkServerTraceDoor).toHaveBeenCalledTimes(1);
    expect(screen.getByText('server')).toBeInTheDocument();
  });

  it('says the photo stays once the server answers that it is off, even with Always', async () => {
    server.on = false;
    useServerTrace.setState({ answer: 'allowed' });
    render(<Line />);
    expect(screen.getByText('server')).toBeInTheDocument();
    await act(async () => {});
    expect(screen.getByText('device')).toBeInTheDocument();
  });
});
