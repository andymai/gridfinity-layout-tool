import { describe, expect, it } from 'vitest';
import { modeOf, pageFor } from './askAiMode';

describe('askAiMode', () => {
  it('names the tool in the page value, and the selected bin in the layout editor', () => {
    expect(pageFor('layout', false)).toBe('app/layout');
    expect(pageFor('layout', true)).toBe('app/layout/bin');
    expect(pageFor('designer', true)).toBe('app/designer');
    expect(pageFor('baseplate', false)).toBe('app/baseplate');
  });

  it('reads the tool back from a page value, and none from a docs page', () => {
    expect(modeOf('app/layout/bin')).toBe('layout');
    expect(modeOf('app/designer')).toBe('designer');
    expect(modeOf('app/baseplate')).toBe('baseplate');
    expect(modeOf('/layouts/half-grid')).toBeNull();
    expect(modeOf('app/layouts')).toBeNull();
  });
});
