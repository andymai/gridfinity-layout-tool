import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { isOk } from '@/core/result';
import type { Layout } from '@/core/types';
import { setLowProfileBase } from './setLowProfileBase';
import { makeLayout } from './_testHelpers';
import { makeBin } from '@/core/cqrs/v2/domain/bin/_testHelpers';

function applyEnabled(layout: Layout, enabled: boolean): Layout {
  const result = setLowProfileBase.handle({ enabled }, { aggregate: layout });
  if (!isOk(result)) throw new Error('handle failed');
  return produce(layout, (draft) => {
    setLowProfileBase.apply(
      { type: 'layout.lowProfileBaseSet', payload: result.value.event.payload },
      draft
    );
  });
}

describe('v2 layout.setLowProfileBase', () => {
  it('reads an unset layout as standard for undo', () => {
    const result = setLowProfileBase.handle({ enabled: true }, { aggregate: makeLayout() });
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload).toEqual({ enabled: true, previousEnabled: false });
  });

  it('captures an enabled layout for undo', () => {
    const low = applyEnabled(makeLayout(), true);
    const result = setLowProfileBase.handle({ enabled: false }, { aggregate: low });
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload).toEqual({ enabled: false, previousEnabled: true });
  });

  it('stores true when enabled', () => {
    expect(applyEnabled(makeLayout(), true).lowProfileBase).toBe(true);
  });

  it('removes the field rather than storing false', () => {
    const low = applyEnabled(makeLayout(), true);
    const standard = applyEnabled(low, false);
    expect('lowProfileBase' in standard).toBe(false);
  });

  it('clears printed marks when the base changes, and keeps them otherwise', () => {
    const layout = makeLayout({ bins: [makeBin('bin_1', { printed: true })] });
    expect(applyEnabled(layout, true).bins[0].printed).toBeUndefined();
    expect(applyEnabled(layout, false).bins[0].printed).toBe(true);
  });
});
