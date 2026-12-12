import { describe, it, expect, beforeEach } from 'vitest';
import { loadLastCategory, saveLastCategory } from './railPrefsStorage';

const KEY = 'gridfinity-designer-category-v1';

describe('railPrefsStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('opens Top for a stored features page', () => {
    localStorage.setItem(KEY, 'features');
    expect(loadLastCategory()).toBe('top');
  });

  it('opens Top for a stored lid page', () => {
    localStorage.setItem(KEY, 'lid');
    expect(loadLastCategory()).toBe('top');
  });

  it('opens Appearance for a stored style page', () => {
    localStorage.setItem(KEY, 'style');
    expect(loadLastCategory()).toBe('appearance');
  });

  it('opens Appearance for a stored finishing page', () => {
    localStorage.setItem(KEY, 'finishing');
    expect(loadLastCategory()).toBe('appearance');
  });

  it('opens Shape for a stored print page', () => {
    localStorage.setItem(KEY, 'print');
    expect(loadLastCategory()).toBe('shape');
  });

  it('round-trips every group', () => {
    for (const group of ['shape', 'top', 'interior', 'base', 'text', 'appearance'] as const) {
      saveLastCategory(group);
      expect(loadLastCategory()).toBe(group);
    }
  });

  it('ignores an unknown value, an inherited key and the selection slot', () => {
    localStorage.setItem(KEY, 'bogus');
    expect(loadLastCategory()).toBeNull();
    localStorage.setItem(KEY, 'toString');
    expect(loadLastCategory()).toBeNull();
    saveLastCategory('selection');
    expect(localStorage.getItem(KEY)).toBe('toString');
  });
});
