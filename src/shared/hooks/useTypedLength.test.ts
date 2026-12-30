import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { useTypedLength } from '@/shared/hooks/useTypedLength';

describe('useTypedLength', () => {
  beforeEach(() => resetAllStores());

  it('keeps the real size of a typed length when the unit changes', () => {
    setMeasureUnit('in');
    const { result } = renderHook(() => useTypedLength());
    act(() => void result.current.type('6,50'));
    act(() => setMeasureUnit('cm'));
    expect(result.current.text).toBe('16.51');
    expect(result.current.mm).toBeCloseTo(165.1, 9);
    act(() => setMeasureUnit('in'));
    expect(result.current.text).toBe('6,50');
  });

  it('shows a very short length as typed, not as zero, when the unit changes', () => {
    const { result } = renderHook(() => useTypedLength());
    act(() => void result.current.type('0.01'));
    act(() => setMeasureUnit('in'));
    expect(result.current.text).toBe('0.000394');
    expect(result.current.mm).toBe(0.01);
  });

  it('starts from a very short length without rounding it to zero', () => {
    setMeasureUnit('in');
    const { result } = renderHook(() => useTypedLength(0.01));
    expect(result.current.text).toBe('0.000394');
    expect(result.current.mm).toBe(0.01);
  });

  it('leaves a text that is no number as it is', () => {
    const { result } = renderHook(() => useTypedLength());
    act(() => void result.current.type('abc'));
    act(() => setMeasureUnit('cm'));
    expect(result.current.text).toBe('abc');
    expect(result.current.mm).toBeNaN();
  });
});
