import { describe, expect, it } from 'vitest';
import { formatProposeAppearanceChanges, proposeAppearanceChangesInput } from './appearanceChanges';

describe('formatProposeAppearanceChanges', () => {
  it('tells the model that the card Undo reverts an applied set', () => {
    const text = formatProposeAppearanceChanges({ outcome: 'applied' }, 'Use a light theme');
    expect(text).toContain('"Use a light theme"');
    expect(text).toContain('The Undo on the card');
  });

  it('tells the model to warn the reader when the browser refused the save', () => {
    const text = formatProposeAppearanceChanges({ outcome: 'applied', unsaved: true }, 'Light');
    expect(text).toContain('refused to save them, so a reload loses them');
  });

  it('quotes the refused setting and the reason', () => {
    const text = formatProposeAppearanceChanges(
      { outcome: 'refused', path: 'theme', reason: 'theme takes dark, light, system.' },
      ''
    );
    expect(text).toContain('the change to "theme"');
    expect(text).toContain('"theme takes dark, light, system."');
  });
});

describe('proposeAppearanceChangesInput', () => {
  it('takes each setting once at most, in one list', () => {
    const set = ['theme', 'accentColor', 'uiDensity', 'previewBackground', 'theme'].map((path) => ({
      path,
      value: 'x',
    }));
    expect(proposeAppearanceChangesInput.safeParse({ summary: 'a', set }).success).toBe(false);
    expect(
      proposeAppearanceChangesInput.safeParse({ summary: 'a', set: set.slice(0, 4) }).success
    ).toBe(true);
  });
});
