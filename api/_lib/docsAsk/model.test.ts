import { describe, expect, it } from 'vitest';
import { HAIKU, SONNET, askModel, modelNamed } from './model.js';

describe('askModel', () => {
  it.each([
    ['app', '2027-01-11T23:59:59.999Z', 'claude-haiku-5-5'],
    ['app', '2027-01-12T00:00:00.000Z', 'claude-sonnet-5-6'],
    ['docs', '2027-01-11T23:59:59.999Z', 'claude-sonnet-5-6'],
    ['docs', '2027-01-12T00:00:00.000Z', 'claude-sonnet-5-6'],
  ] as const)('the %s door at %s asks %s', (door, at, id) => {
    expect(askModel(door, new Date(at)).id).toBe(id);
  });

  it('thinks harder at the app door, where changes get decided', () => {
    for (const model of [HAIKU, SONNET]) {
      expect(model.effort).toEqual({ docs: 'medium', app: 'high' });
    }
  });
});

describe('modelNamed', () => {
  it('gives the eval the parts that production sends', () => {
    expect(modelNamed('claude-sonnet-5-6')).toBe(SONNET);
    expect(modelNamed('claude-haiku-5-5')).toBe(HAIKU);
  });
});
