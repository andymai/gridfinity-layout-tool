import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { isOk } from '@/core/result';
import { mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { setHeightUnitMm } from './setHeightUnitMm';
import { makeLayout } from './_testHelpers';
import { makeBin } from '@/core/cqrs/v2/domain/bin/_testHelpers';

describe('v2 layout.setHeightUnitMm', () => {
  it('clamps to [1, 50]', () => {
    const layout = makeLayout();
    const result = setHeightUnitMm.handle({ mm: 9999 }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload.mm).toBe(50);
  });

  it('apply() updates heightUnitMm', () => {
    const layout = makeLayout();
    const result = setHeightUnitMm.handle({ mm: 12 }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');

    const applied = produce(layout, (draft) => {
      setHeightUnitMm.apply(
        { type: 'layout.heightUnitMmSet', payload: result.value.event.payload },
        draft
      );
    });
    expect(applied.heightUnitMm).toBe(mm(12));
  });

  it('apply() clears printed marks when the unit changes, and keeps them otherwise', () => {
    const layout = makeLayout({ bins: [makeBin('bin_1', { printed: true })] });
    const run = (value: number): Layout => {
      const result = setHeightUnitMm.handle({ mm: value }, { aggregate: layout });
      if (!isOk(result)) throw new Error('handle failed');
      return produce(layout, (draft) => {
        setHeightUnitMm.apply(
          { type: 'layout.heightUnitMmSet', payload: result.value.event.payload },
          draft
        );
      });
    };

    expect(run(10).bins[0].printed).toBeUndefined();
    expect(run(7).bins[0].printed).toBe(true);
  });
});
