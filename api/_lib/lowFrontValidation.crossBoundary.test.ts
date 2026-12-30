/**
 * The server's low front bounds are hand-copied from the client, since api/
 * cannot import src/ at runtime. A client range widened without this file makes
 * every synced or shared bin past the old one silently lose its low front.
 */
import { describe, expect, it } from 'vitest';

import * as server from './lowFrontValidation.js';
import * as client from '@/shared/types/bin';

describe('low front bounds mirror the client', () => {
  it.each([
    'LOW_FRONT_MIN_HEIGHT_MM',
    'LOW_FRONT_MAX_HEIGHT_MM',
    'LOW_FRONT_MIN_ANGLE_DEG',
    'LOW_FRONT_MAX_ANGLE_DEG',
  ] as const)('%s', (name) => {
    expect(server[name]).toBe(client[name]);
  });

  it('sides', () => {
    expect([...server.LOW_FRONT_SIDES]).toEqual([...client.LOW_FRONT_SIDES]);
  });
});

describe('withSanitizedLowFront', () => {
  const lowFront = { side: 'left', heightMm: 12, angleDeg: 45 };

  it('keeps a well-formed one', () => {
    expect(server.withSanitizedLowFront({ width: 2, lowFront })).toEqual({ width: 2, lowFront });
  });

  it.each([
    ['an unknown side', { ...lowFront, side: 'up' }],
    ['a height past the range', { ...lowFront, heightMm: 101 }],
    ['an angle past the range', { ...lowFront, angleDeg: 10 }],
    ['a missing field', { side: 'left', heightMm: 12 }],
    ['an unknown field', { ...lowFront, extra: 1 }],
    ['a value that is no object', 'low'],
  ])('drops %s and keeps the design', (_name, bad) => {
    expect(server.withSanitizedLowFront({ width: 2, lowFront: bad })).toEqual({ width: 2 });
  });
});
