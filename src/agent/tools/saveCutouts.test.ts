import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { designBinInput } from '../contract';
import { contentBounds } from '@/features/bin-designer/domain';
import { runDesignBin } from './designBin';
import { cutoutsForLibrary } from './saveCutouts';

const context = { origin: 'https://example.test' };

type DesignCall = z.input<typeof designBinInput>;

async function designed(input: DesignCall): Promise<{ link: string; ids: string[] }> {
  const run = await runDesignBin(designBinInput.parse(input), context);
  if (run.data === undefined) throw new Error(run.content);
  return { link: run.data.link, ids: (run.data.floor?.pockets ?? []).map((pocket) => pocket.id) };
}

const TWO_POCKETS: DesignCall = {
  name: 'Pliers',
  set: [
    { path: 'width', value: 4 },
    { path: 'depth', value: 3 },
  ],
  pockets: [
    {
      path: 'new.1',
      value: { shape: 'rectangle', x: 20, y: 30, width: 40, depth: 20, cutDepth: 12 },
    },
    { path: 'new.2', value: { shape: 'circle', x: 90, y: 30, width: 20, depth: 20 } },
  ],
};

describe('cutoutsForLibrary', () => {
  it('takes the chosen pockets to the corner of a new item, as the editor saves them', async () => {
    const { link, ids } = await designed(TWO_POCKETS);

    const saved = await cutoutsForLibrary({ base: link, pockets: [ids[0]], name: 'Plate' });

    if (!saved.ok) throw new Error(saved.error);
    const { cutouts } = saved.value.content.params;
    expect(cutouts).toHaveLength(1);
    expect(cutouts[0]).toMatchObject({ shape: 'rectangle', cutDepth: 12 });
    expect(contentBounds(cutouts)).toMatchObject({ minX: 0, minY: 0 });
    expect(saved.value).toMatchObject({ name: 'Plate', count: 1 });
  });

  it('brings the whole group of a pocket, so its finger cut comes with it', async () => {
    const first = await designed(TWO_POCKETS);
    const { link, ids } = await designed({
      name: 'Pliers',
      base: first.link,
      pockets: [{ path: 'fingerAccess.1', value: { id: first.ids[0] } }],
    });
    expect(ids).toHaveLength(3);

    const saved = await cutoutsForLibrary({ base: link, pockets: [first.ids[0]], name: 'Plate' });

    if (!saved.ok) throw new Error(saved.error);
    const { cutouts } = saved.value.content.params;
    expect(cutouts).toHaveLength(2);
    const [pocket, finger] = cutouts;
    expect(pocket.parentGroups).toHaveLength(1);
    expect(finger.parentGroups).toEqual(pocket.parentGroups);
  });

  it('names the pockets of the design for an id that it does not hold', async () => {
    const { link, ids } = await designed(TWO_POCKETS);

    const saved = await cutoutsForLibrary({ base: link, pockets: ['pocket-9'], name: 'Plate' });

    expect(saved.ok).toBe(false);
    if (saved.ok) return;
    expect(saved.error).toContain('pocket-9');
    for (const id of ids) expect(saved.error).toContain(id);
  });

  it('refuses a link that holds no design', async () => {
    const saved = await cutoutsForLibrary({
      base: 'https://example.test/bin-designer#d=nonsense',
      pockets: ['pocket-1'],
      name: 'Plate',
    });

    expect(saved).toMatchObject({ ok: false });
  });
});
