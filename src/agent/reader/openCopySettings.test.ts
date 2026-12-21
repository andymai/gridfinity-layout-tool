import { describe, expect, it } from 'vitest';
import type { CopySettingId } from '../contract/openCopySettings';
import { COPY_PREVIEW, openedCopy, prepareCopySettings } from './openCopySettings';
import type { CopySettingsBin, CopySettingsFacts, PreparedCopy } from './openCopySettings';

const BINS: Record<string, CopySettingsBin> = {
  whisks: { name: 'Whisks', saved: true },
  tea: { name: 'Tea bags', saved: true },
  clips: { name: 'Clips', saved: true },
  tall: { name: 'Tea bags, tall', saved: true, parentId: 'tea' },
  unsaved: { name: 'New bin', saved: false },
};

function facts(over: Partial<CopySettingsFacts> = {}): CopySettingsFacts {
  return {
    bins: new Map(Object.entries(BINS)),
    openId: 'whisks',
    previewActive: false,
    plan: (_from, toIds, settings?: readonly CopySettingId[]) => ({
      settings: settings ?? ['wallThickness'],
      designs: toIds.length,
      skips: 0,
    }),
    ...over,
  };
}

const reason = (prepared: PreparedCopy): string =>
  prepared.kind === 'refused' && prepared.data.outcome === 'refused' ? prepared.data.reason : '';

describe('prepareCopySettings', () => {
  it('plans a copy from the named design', () => {
    expect(prepareCopySettings(facts(), { fromId: 'tea', toIds: ['clips'] })).toEqual({
      kind: 'ready',
      copy: {
        fromId: 'tea',
        name: 'Tea bags',
        toIds: ['clips'],
        settings: ['wallThickness'],
        designs: 1,
        skips: 0,
      },
    });
  });

  it('copies from the open design, saved or not, when the call names none', () => {
    const open = prepareCopySettings(facts(), { toIds: ['tea'] });
    expect(open.kind === 'ready' && open.copy.fromId).toBe('whisks');
    const unsaved = prepareCopySettings(facts({ openId: 'unsaved' }), { toIds: ['tea'] });
    expect(unsaved.kind === 'ready' && unsaved.copy.name).toBe('New bin');
    expect(reason(prepareCopySettings(facts({ openId: null }), { toIds: ['tea'] }))).toContain(
      'No bin design is open in the bin designer. Give fromId'
    );
  });

  it('names the field that does not fit the tool', () => {
    expect(reason(prepareCopySettings(facts(), { toIds: ['tea'], settings: ['walls'] }))).toContain(
      'The input has a problem at "settings"'
    );
    expect(reason(prepareCopySettings(facts(), { toIds: [] }))).toContain('"toIds"');
    expect(reason(prepareCopySettings(facts(), { toIds: ['tea'], kind: 'x' }))).toContain('"kind"');
  });

  it('refuses when the designs did not load, and during a preview', () => {
    expect(reason(prepareCopySettings(null, { toIds: ['tea'] }))).toContain(
      "could not read the reader's saved designs"
    );
    expect(reason(prepareCopySettings(facts({ previewActive: true }), { toIds: ['tea'] }))).toBe(
      COPY_PREVIEW
    );
  });

  it('refuses a design that the device does not hold as a saved bin', () => {
    expect(reason(prepareCopySettings(facts(), { fromId: 'gone', toIds: ['tea'] }))).toContain(
      'no saved bin design with the id "gone"'
    );
    expect(reason(prepareCopySettings(facts(), { fromId: 'unsaved', toIds: ['tea'] }))).toContain(
      'no saved bin design with the id "unsaved"'
    );
    expect(reason(prepareCopySettings(facts(), { toIds: ['tea', 'unsaved', 'gone'] }))).toContain(
      'with the id "unsaved", "gone"'
    );
  });

  it('refuses a design named twice, and the source among the targets', () => {
    expect(reason(prepareCopySettings(facts(), { toIds: ['tea', 'tea'] }))).toContain(
      'names a design more than once'
    );
    expect(reason(prepareCopySettings(facts(), { toIds: ['tea', 'whisks'] }))).toContain(
      'toIds names the design to copy from'
    );
  });

  it('offers the parent of a linked variant', () => {
    expect(reason(prepareCopySettings(facts(), { toIds: ['tall'] }))).toBe(
      'The design "tall" is a linked variant of "Tea bags", and takes its settings from there. Copy to its parent, id "tea", instead.'
    );
  });

  it('refuses a copy that ticks nothing, or changes no design', () => {
    const none = facts({ plan: () => ({ settings: [], designs: 0, skips: 0 }) });
    expect(reason(prepareCopySettings(none, { toIds: ['tea'] }))).toContain(
      'Name the settings to copy in settings'
    );
    const same = facts({ plan: (_f, _t, s) => ({ settings: s ?? [], designs: 0, skips: 1 }) });
    expect(reason(prepareCopySettings(same, { toIds: ['tea'], settings: ['magnets'] }))).toContain(
      'No design of toIds changes'
    );
  });

  it('gives the chat what the window opened with', () => {
    const prepared = prepareCopySettings(facts(), { toIds: ['tea', 'clips'] });
    if (prepared.kind !== 'ready') throw new Error('refused');
    expect(openedCopy(prepared.copy)).toEqual({
      outcome: 'opened',
      name: 'Whisks',
      settings: ['wallThickness'],
      designs: 2,
      skips: 0,
    });
  });
});
