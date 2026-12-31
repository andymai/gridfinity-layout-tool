import { describe, expect, it } from 'vitest';
import { freeName } from './designNames';

describe('freeName', () => {
  it('keeps a name that no design has', () => {
    expect(freeName('Screws', new Set(['Nuts']))).toBe('Screws');
  });

  it('counts up past each name that is taken', () => {
    expect(freeName('Screws', new Set(['Screws', 'Screws 2']))).toBe('Screws 3');
  });
});
