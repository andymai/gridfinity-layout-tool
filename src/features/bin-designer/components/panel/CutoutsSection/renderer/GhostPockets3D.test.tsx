import { describe, it, expect } from 'vitest';
import { GhostPockets3D } from './GhostPockets3D';

/**
 * An R3F component, which jsdom cannot mount, so only its export contract is
 * checked here. What it draws is `ghostPocketMarks`, and how it fades is
 * `useGhostFade`, each covered by its own test.
 */
describe('GhostPockets3D', () => {
  it('exports a function component', () => {
    expect(typeof GhostPockets3D).toBe('function');
    expect(GhostPockets3D.name).toBe('GhostPockets3D');
  });
});
