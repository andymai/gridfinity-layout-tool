import { describe, expect, it } from 'vitest';
import { isOk } from '@/core/result';
import type { StoredDesign } from '../changes/storedDesigns';
import type { McpProposeDesignChangesInput } from '../contract/proposals';
import { runDesignBin } from './designBin';
import { prepareDesignProposal } from './designProposal';

const saved = async (input: Parameters<typeof runDesignBin>[0]): Promise<StoredDesign> => {
  const run = await runDesignBin(input, { origin: 'https://example.test' });
  if (run.design === undefined) throw new Error(run.content);
  return { id: 'design_1_abc123', modifiedAt: 5, design: { ...run.design, tags: [] } };
};

const input = (
  changes: Pick<McpProposeDesignChangesInput, 'set' | 'pockets'>
): McpProposeDesignChangesInput => ({
  designId: 'design_1_abc123',
  summary: 'Make it wider',
  ...changes,
});

const POCKET = { shape: 'rectangle', x: 5, y: 5, width: 20, depth: 10 };

describe('prepareDesignProposal', () => {
  it('runs the settings on the saved design, and tells what moves', async () => {
    const stored = await saved({ name: 'Screw bin', set: [{ path: 'width', value: 3 }] });
    const prepared = prepareDesignProposal(stored, input({ set: [{ path: 'width', value: 4 }] }));
    if (!isOk(prepared)) throw new Error(prepared.error);
    expect(prepared.value).toMatchObject({
      name: 'Screw bin',
      set: [{ path: 'width', value: 4 }],
      pockets: [],
    });
    expect(prepared.value.effect).toContain('width from 3 to 4');
    expect(prepared.value.effect).toContain('print bed');
  });

  it('runs pocket changes after the settings that make the bin solid', async () => {
    const stored = await saved({ name: 'Tray', set: [{ path: 'width', value: 3 }] });
    const pockets = [{ path: 'new.1', value: POCKET }];
    const alone = prepareDesignProposal(stored, input({ pockets }));
    expect(alone).toMatchObject({ ok: false });
    if (!isOk(alone)) expect(alone.error).toContain('not a solid bin');
    const both = prepareDesignProposal(
      stored,
      input({ set: [{ path: 'style', value: 'solid' }], pockets })
    );
    if (!isOk(both)) throw new Error(both.error);
    expect(both.value.effect).toContain('Pockets: 1 added, 0 changed and 0 removed.');
    expect(both.value.pockets).toEqual(pockets);
  });

  it('refuses pocket changes that leave each pocket as it is', async () => {
    const stored = await saved({
      name: 'Tray',
      set: [{ path: 'style', value: 'solid' }],
      pockets: [{ path: 'new.1', value: POCKET }],
    });
    const same = prepareDesignProposal(
      stored,
      input({ pockets: [{ path: 'pocket-1.x', value: 5 }] })
    );
    expect(same).toMatchObject({ ok: false });
    if (!isOk(same)) expect(same.error).toContain('already');
    const moved = prepareDesignProposal(
      stored,
      input({ pockets: [{ path: 'pocket-1.x', value: 8 }] })
    );
    expect(isOk(moved)).toBe(true);
  });

  it('refuses a value that the designer cannot make, with the setting', async () => {
    const stored = await saved({ name: 'Screw bin', set: [{ path: 'width', value: 3 }] });
    const prepared = prepareDesignProposal(
      stored,
      input({ set: [{ path: 'width', value: 9000 }] })
    );
    expect(isOk(prepared)).toBe(false);
    if (!isOk(prepared)) {
      expect(prepared.error).toContain('width');
      expect(prepared.error).toContain('Nothing was sent.');
    }
  });

  it('refuses changes that move nothing, an empty call and a tool set', async () => {
    const stored = await saved({ name: 'Screw bin', set: [{ path: 'width', value: 3 }] });
    const reasons = [
      input({ set: [{ path: 'width', value: 3 }] }),
      input({}),
      input({ pockets: [{ path: 'toolSet.1', value: { family: 'hexKey' } }] }),
    ].map((one) => {
      const prepared = prepareDesignProposal(stored, one);
      return isOk(prepared) ? 'sent' : prepared.error;
    });
    expect(reasons[0]).toContain('already');
    expect(reasons[1]).toContain('Give one setting');
    expect(reasons[2]).toContain('tool set does not go in a proposal');
  });

  it.each([
    ['no design', null, 'no bin design with this id'],
    ['a blob that is no design', { id: 'x', modifiedAt: 1, design: 5 }, 'no bin design'],
    [
      'an assembly',
      { id: 'x', modifiedAt: 1, design: { name: 'Rack', kind: 'assembly' } },
      'not a parametric bin',
    ],
    [
      'settings that the designer does not load',
      { id: 'x', modifiedAt: 1, design: { name: 'Bad', params: { width: 'wide' } } },
      'does not load this design',
    ],
  ])('refuses %s', (_name, stored, why) => {
    const prepared = prepareDesignProposal(stored, input({ set: [{ path: 'width', value: 4 }] }));
    expect(isOk(prepared)).toBe(false);
    if (!isOk(prepared)) expect(prepared.error).toContain(why);
  });
});
