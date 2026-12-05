import { describe, expect, it } from 'vitest';
import type { PlanView } from '@/agent/contract';
import { planCaption, planDescription, planOpenLabel } from './planMap';

const plan = (width: number, depth: number): PlanView => ({
  handle: '0a1b2c3d',
  title: 'Tools',
  grid: { width, depth },
  bins: [
    { label: 'Tray', x: 0, y: 0, width: 1, depth: 1, layer: 2, color: '#fbbf24' },
    { label: 'M3 screws', x: 0, y: 0, width: 1, depth: 1, layer: 1, color: '#334155' },
  ],
  stashed: [{ label: 'Case', reason: 'no room left on its layer' }],
  link: 'https://gridfinitylayouttool.com/#plan=v1.abc',
});

describe('the plan map', () => {
  it('describes each bin and the stash for a screen reader', () => {
    expect(planDescription(plan(2, 2))).toEqual([
      'Tray: 1 × 1 units, 0 across and 0 back from the front-left corner, on layer 2.',
      'M3 screws: 1 × 1 units, 0 across and 0 back from the front-left corner.',
      'Case: in the stash, no room left on its layer.',
    ]);
  });

  it('names the grid, the bins and the stash', () => {
    expect(planCaption(plan(2, 2))).toBe('2 × 2 units · 2 bins · 1 in the stash');
    expect(planOpenLabel(plan(2, 2))).toBe('Open in the layout editor');
  });

  it('shows a drawer without bins as the empty drawer, to open as it is', () => {
    const drawer: PlanView = { ...plan(12, 10.5), bins: [], stashed: [] };
    expect(planCaption(drawer)).toBe('12 × 10.5 units · empty drawer');
    expect(planOpenLabel(drawer)).toBe('Open this drawer');
    expect(planDescription(drawer)).toEqual([]);
  });
});
