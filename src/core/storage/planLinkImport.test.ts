import { afterEach, describe, expect, it, vi } from 'vitest';
import { planInput } from '@/shared/plan/planInput';
import { isOk } from '@/core/result';
import { encodePlanLink } from '@/shared/plan/planLink';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { portWithLateCheck } from '@/test/mocks/designStorePort';
import { registerDesignStorePort, resetDesignStorePort } from './designStorePort';
import { importPlanLink } from './planLinkImport';

const plan = planInput.parse({
  title: 'Screw drawer',
  grid: { width: 4, depth: 3 },
  bins: [{ label: 'M3', width: 1, depth: 1, height: 3, count: 2 }],
});

const built = encodePlanLink(plan);
if (!isOk(built)) throw new Error('plan too large');
const link = built.value;

describe('importPlanLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds the planned layout and gives it fresh ids', async () => {
    const first = await importPlanLink(link);
    const second = await importPlanLink(link);
    expect(first.errors).toEqual([]);
    expect(first.layout?.name).toBe('Screw drawer');
    expect(first.layout?.bins.map((bin) => bin.label)).toEqual(['M3', 'M3']);
    expect(first.layout?.bins[0].id).not.toBe(second.layout?.bins[0].id);
  });

  it('keeps the link of a bin whose design this device holds, through the fresh ids', async () => {
    registerLinkedSlantResolver((id) =>
      id === 'pens' ? { width: 2, depth: 1, height: 3 } : undefined
    );
    try {
      const linked = encodePlanLink(
        planInput.parse({
          grid: { width: 4, depth: 3 },
          bins: [
            { label: 'Pens', width: 2, depth: 1, height: 3, design: 'pens' },
            { label: 'Gone', width: 1, depth: 1, height: 3, design: 'deleted' },
          ],
        })
      );
      if (!isOk(linked)) throw new Error('plan too large');
      const opened = await importPlanLink(linked.value);
      expect(opened.errors).toEqual([]);
      const byLabel = new Map(opened.layout?.bins.map((bin) => [bin.label, bin]));
      expect(byLabel.get('Pens')?.linkedDesignId).toBe('pens');
      expect(byLabel.get('Pens')?.id).not.toBe('plan-bin-1');
      expect(byLabel.get('Gone')?.linkedDesignId).toBeUndefined();
      expect(opened.unlinked).toBe(1);
    } finally {
      registerLinkedSlantResolver(null);
    }
  });

  it('names the bins with no stacking lip by their fresh ids', async () => {
    const lipless = encodePlanLink(
      planInput.parse({
        grid: { width: 4, depth: 3 },
        bins: [
          { label: 'Spoons', width: 1, depth: 1, height: 3, stackingLip: false, count: 2 },
          { label: 'Forks', width: 1, depth: 1, height: 3, stackingLip: true },
          { label: 'Knives', width: 2, depth: 1, height: 3 },
        ],
      })
    );
    if (!isOk(lipless)) throw new Error('plan too large');
    registerDesignStorePort(portWithLateCheck());
    expect(await importPlanLink(lipless.value)).toMatchObject({
      layout: null,
      problem: 'not-loaded',
    });
    const opened = await importPlanLink(lipless.value);
    resetDesignStorePort();
    const spoons = opened.layout?.bins.filter((bin) => bin.label === 'Spoons').map((bin) => bin.id);
    expect(spoons).toHaveLength(2);
    expect(opened.noLipBins).toEqual(spoons);
    expect(spoons).not.toContain('plan-bin-1');
    expect((await importPlanLink(link)).noLipBins).toEqual([]);
  });

  it('opens a drawer without bins at its grid and height', async () => {
    const drawer = encodePlanLink(
      planInput.parse({ drawer: { width: 52, depth: 44, height: 8, unit: 'cm' }, bins: [] })
    );
    if (!isOk(drawer)) throw new Error('plan too large');
    const opened = await importPlanLink(drawer.value);
    expect(opened.errors).toEqual([]);
    expect(opened.layout?.drawer).toMatchObject({
      width: 12,
      depth: 10,
      measuredMm: { width: 520, depth: 440, height: 80 },
    });
    expect(opened.layout?.bins).toEqual([]);
    expect(opened.layout?.layers).toHaveLength(1);
  });

  it('asks for an update when the link is from a newer app', async () => {
    expect(await importPlanLink(`v9.${link.slice(3)}`)).toEqual({
      layout: null,
      errors: [],
      problem: 'newer-version',
      unlinked: 0,
    });
  });

  it('asks for a browser update where plan links cannot inflate', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    expect((await importPlanLink(link)).problem).toBe('unsupported');
  });

  it('reports a damaged link', async () => {
    expect((await importPlanLink('v1.@@@')).problem).toBe('malformed');
  });
});
