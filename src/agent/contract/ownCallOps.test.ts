import { describe, expect, it } from 'vitest';
import { packCallFor } from './ownCallOps';

describe('packCallFor', () => {
  it('keeps the turn option of the last fit', () => {
    const turned = { set: [{ path: 'fit.1', value: { turn: false } }] };
    expect(packCallFor(turned)).toContain('pack {"turn":false}');
    expect(
      packCallFor({
        set: [
          { path: 'fit.1', value: { turn: false } },
          { path: 'fit.2', value: {} },
        ],
      })
    ).toContain('pack {}');
  });

  it('names no pack for a call with another op, or with no fit', () => {
    expect(packCallFor({ set: [{ path: 'p1.x', value: 3 }] })).toBeNull();
    expect(
      packCallFor({
        set: [
          { path: 'fit.1', value: {} },
          { path: 'smooth.1', value: {} },
        ],
      })
    ).toBeNull();
  });
});
