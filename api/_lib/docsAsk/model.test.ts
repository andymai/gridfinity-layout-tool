import { describe, expect, it } from 'vitest';
import { HAIKU, SONNET, SONNET_FROM, askModel, modelNamed } from './model.js';

describe('askModel', () => {
  it.each([
    ['2026-12-28T12:00:00.000Z', 'claude-haiku-5-5'],
    ['2027-01-11T23:59:59.999Z', 'claude-haiku-5-5'],
    ['2027-01-12T00:00:00.000Z', 'claude-sonnet-5-6'],
    ['2027-06-01T00:00:00.000Z', 'claude-sonnet-5-6'],
  ])('at %s asks %s', (at, id) => {
    expect(askModel(new Date(at)).id).toBe(id);
  });

  it('thinks harder at the app door, where changes get decided', () => {
    for (const model of [HAIKU, SONNET]) {
      expect(model.effort).toEqual({ docs: 'medium', app: 'high' });
    }
  });
});

describe('modelNamed', () => {
  it('gives the eval the parts that production sends, or the API defaults', () => {
    expect(modelNamed(askModel(SONNET_FROM).id)).toBe(SONNET);
    expect(modelNamed('claude-haiku-5-5')).toBe(HAIKU);
    expect(modelNamed('claude-opus-5-6')).toMatchObject({
      id: 'claude-opus-5-6',
      fallbacks: { chat: 'default', summary: 'default' },
    });
  });
});
