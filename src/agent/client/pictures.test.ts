import { describe, expect, it } from 'vitest';
import { picturesField, takePictures } from './pictures';
import type { HeldPictures } from './pictures';
import type { CallResult, PreparedCall } from './sessionTypes';

const read = (id: string, picture?: string): PreparedCall => ({
  id,
  title: 'The preview',
  preview: null,
  data: { outcome: 'shown' },
  unavailable: false,
  ...(picture === undefined ? {} : { picture }),
});
const shared = (callId: string): CallResult => ({
  callId,
  status: 'shared',
  data: { outcome: 'shown' },
});

describe('the pictures of a turn', () => {
  it('holds two pictures of shared reads, and sends a third read as the limit', () => {
    const held: HeldPictures = new Map();
    const calls = [read('a', 'A'), read('b', 'B'), read('c', 'C'), read('d')];
    const results = takePictures(held, 1, calls, [
      shared('a'),
      shared('b'),
      shared('c'),
      shared('d'),
    ]);
    expect(results.map((result) => (result.status === 'shared' ? result.data : null))).toEqual([
      { outcome: 'shown' },
      { outcome: 'shown' },
      { outcome: 'limit' },
      { outcome: 'shown' },
    ]);
    expect(picturesField(held.get(1))).toEqual({
      pictures: [
        { callId: 'a', mediaType: 'image/jpeg', data: 'A' },
        { callId: 'b', mediaType: 'image/jpeg', data: 'B' },
      ],
    });
  });

  it('holds no picture of a declined read, and counts the cap over the resumes of one turn', () => {
    const held: HeldPictures = new Map();
    takePictures(held, 1, [read('a', 'A')], [{ callId: 'a', status: 'declined' }]);
    expect(picturesField(held.get(1))).toEqual({});
    takePictures(held, 1, [read('b', 'B')], [shared('b')]);
    takePictures(held, 1, [read('c', 'C')], [shared('c')]);
    const [third] = takePictures(held, 1, [read('d', 'D')], [shared('d')]);
    expect(third).toEqual({ callId: 'd', status: 'shared', data: { outcome: 'limit' } });
    expect(picturesField(undefined)).toEqual({});
  });
});
