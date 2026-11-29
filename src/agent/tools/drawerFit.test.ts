import { describe, expect, it } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { isOk } from '@/core/result';
import { buildDrawerLinkLayout, parseDrawerLink } from '@/shared/utils/drawerLink';
import { drawerFitInput } from '../contract/drawerFit';
import { runDrawerFit } from './drawerFit';

const context = { origin: 'https://example.test' };

describe('runDrawerFit', () => {
  it('gives the drawer link apart from the text, at the origin that the door passes', () => {
    const result = runDrawerFit({ widthMm: 400, depthMm: 300 }, context);
    expect(result.isError).toBe(false);
    expect(result.drawerLink).toBe('https://example.test/?drawer=400x300');
    expect(result.content).not.toContain('https://');
    expect(runDrawerFit({ widthMm: 20, depthMm: 300 }, context).drawerLink).toBeNull();
  });

  it('reports the half-unit grid as the only fit for a drawer under one unit', () => {
    const result = runDrawerFit({ widthMm: 30, depthMm: 30 }, context);
    expect(result.isError).toBe(false);
    expect(result.content).toBe(
      [
        'Drawer: 30 x 30 mm.',
        'No whole-unit grid fits: one grid unit is 42 mm, more than the width and the depth of the drawer.',
        'Half-unit grid: 0.5 x 0.5 units (21 x 21 mm), spare room 9 mm in width and 9 mm in depth. It needs Half-grid mode.',
      ].join('\n')
    );
  });

  it('names the one axis that is under a grid unit', () => {
    const { content } = runDrawerFit({ widthMm: 21, depthMm: 50 }, context);
    expect(content).toContain(
      'No whole-unit grid fits: one grid unit is 42 mm, more than the width of the drawer.'
    );
    expect(content).toContain(
      'Half-unit grid: 0.5 x 1 units (21 x 42 mm), spare room 0 mm in width and 8 mm in depth.'
    );
  });

  // A drawer link opens whole units only, so the app refuses one under 42 mm.
  it('gives no drawer link when only half units fit', () => {
    expect(runDrawerFit({ widthMm: 30, depthMm: 30 }, context).drawerLink).toBeNull();
    const parsed = parseDrawerLink('?drawer=30x30');
    if (parsed === null || !isOk(parsed)) throw new Error('the app cannot read the link');
    expect(isOk(buildDrawerLinkLayout(createDefaultLayout(), parsed.value, 'Drawer'))).toBe(false);
  });

  it('refuses a drawer under half a grid unit, and names the smallest grid', () => {
    const result = runDrawerFit({ widthMm: 20.9, depthMm: 300 }, context);
    expect(result.isError).toBe(true);
    expect(result.content).toContain(
      'from 21 mm (0.5 unit, with Half-grid mode) to 2100 mm (50 units) on each side'
    );
    expect(runDrawerFit({ widthMm: 21, depthMm: 21 }, context).isError).toBe(false);
  });

  // Ask AI runs each earlier tool call again on every request, so the prompt
  // cache holds only when a call gives the same bytes each time.
  it('gives the same bytes for the same input', () => {
    const input = drawerFitInput.parse({ widthMm: 15.5, depthMm: 21, heightMm: 4, unit: 'in' });
    expect(runDrawerFit(input, context)).toEqual(runDrawerFit(input, context));
  });
});
