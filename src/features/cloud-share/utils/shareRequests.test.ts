import { describe, expect, it } from 'vitest';
import { layoutId } from '@/core/types';
import { queueShareRequest } from './shareRequests';

const A = layoutId('a');
const B = layoutId('b');

describe('queueShareRequest', () => {
  it('starts a request when the one before it ends, also when that one fails', async () => {
    const log: string[] = [];
    const first = Promise.withResolvers<number>();

    const failed = queueShareRequest(A, () => {
      log.push('first');
      return first.promise;
    });
    const second = queueShareRequest(A, () => {
      log.push('second');
      return Promise.resolve(2);
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['first']);

    first.reject(new Error('boom'));
    await expect(failed).rejects.toThrow('boom');
    await expect(second).resolves.toBe(2);
    expect(log).toEqual(['first', 'second']);
  });

  it('does not hold back another layout', async () => {
    const never = new Promise<never>(() => {});
    void queueShareRequest(A, () => never);

    await expect(queueShareRequest(B, () => Promise.resolve('b'))).resolves.toBe('b');
  });
});
