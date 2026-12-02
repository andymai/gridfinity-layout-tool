import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useServerTraceUpload, useServerTraceWake } from './useServerTraceWake';

const consent = vi.hoisted(() => ({
  answer: null as 'allowed' | 'declined' | null,
  door: true,
}));

const warm = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./serverTrace', () => ({ warmServerTrace: warm }));

vi.mock('./serverTraceConsent', () => ({
  checkServerTraceDoor: () => Promise.resolve(consent.door),
  useServerTrace: (
    selector: (state: { answer: typeof consent.answer; door: boolean }) => unknown
  ) => selector({ answer: consent.answer, door: consent.door }),
}));

function Line() {
  return <p>{useServerTraceUpload() ? 'server' : 'device'}</p>;
}

describe('useServerTraceWake', () => {
  it('wakes the trace server once, when the scan opens', () => {
    warm.mockClear();
    const { rerender } = renderHook(() => useServerTraceWake());
    rerender();
    expect(warm).toHaveBeenCalledTimes(1);
  });
});

describe('useServerTraceUpload', () => {
  it('says the photo goes to the server only with the server up and Always', async () => {
    const { rerender } = render(<Line />);
    await act(async () => {});
    expect(screen.getByText('device')).toBeInTheDocument();

    consent.answer = 'allowed';
    rerender(<Line />);
    expect(screen.getByText('server')).toBeInTheDocument();

    consent.answer = 'declined';
    rerender(<Line />);
    expect(screen.getByText('device')).toBeInTheDocument();

    consent.answer = 'allowed';
    consent.door = false;
    rerender(<Line />);
    expect(screen.getByText('device')).toBeInTheDocument();
  });
});
