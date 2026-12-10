import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  designerStartupEnded,
  designerStartupOver,
  designerStartupReset,
  onDesignerStartupEnd,
} from './designerStartup';

beforeEach(() => designerStartupReset());

describe('the end of a designer startup load', () => {
  it('reaches each listener until it stops, also one that stops during the call', () => {
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = onDesignerStartupEnd(() => {
      first();
      stopFirst();
    });
    const stopSecond = onDesignerStartupEnd(second);

    designerStartupEnded();
    designerStartupEnded();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);

    stopSecond();
    designerStartupEnded();
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('stays known for a caller that asks after it, until the designer closes or loads again', () => {
    expect(designerStartupOver()).toBe(false);
    designerStartupEnded();
    expect(designerStartupOver()).toBe(true);
    designerStartupReset();
    expect(designerStartupOver()).toBe(false);
  });
});
