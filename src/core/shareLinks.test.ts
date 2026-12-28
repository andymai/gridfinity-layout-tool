import { describe, expect, it } from 'vitest';
import type { ShareLink } from '@/core/types';
import { joinLinks, linksOf } from '@/core/shareLinks';

const link = (id: string, sharedAt: number, deleteToken = `token-${id}`): ShareLink => ({
  id,
  deleteToken,
  sharedAt,
  permission: 'view',
});

describe('shareLinks', () => {
  it('shows the later link and lists the other', () => {
    const joined = joinLinks([link('a', 1), link('b', 2)]);
    expect(joined).toEqual({ ...link('b', 2), others: [link('a', 1)] });
    expect(linksOf(joined)).toEqual([link('b', 2), link('a', 1)]);
  });

  it('reads and writes a single link without the list', () => {
    expect(linksOf(link('a', 1))).toEqual([link('a', 1)]);
    expect(joinLinks([link('a', 1)])).not.toHaveProperty('others');
  });

  it('has nothing for a layout without a link', () => {
    expect(linksOf(undefined)).toEqual([]);
    expect(joinLinks([])).toBeUndefined();
  });

  it('drops the token that a later share under the same id replaced', () => {
    expect(joinLinks([link('a', 1, 'old'), link('a', 2, 'new')])).toEqual(link('a', 2, 'new'));
  });

  it('puts the first of two links with one time first', () => {
    expect(joinLinks([link('a', 1), link('b', 1)])?.id).toBe('a');
  });
});
