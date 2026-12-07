import { describe, expect, it } from 'vitest';
import {
  describeVersion,
  formatVersions,
  listVersionsInput,
  restoreVersionInput,
  versionsData,
} from './edits';
import type { KeptVersionRecord } from './edits';

const KEPT: KeptVersionRecord = {
  id: '11111111-2222-3333-4444-555555555555',
  kind: 'layout',
  itemId: 'aaaaaaaaaaaa',
  name: 'Bench "top" drawer',
  cause: 'change',
  by: 'Desk Helper',
  createdAt: Date.UTC(2026, 11, 6, 14, 3, 59),
};

describe('the version contract', () => {
  it('describes a kept version with its moment in UTC, to the minute', () => {
    expect(describeVersion(KEPT)).toEqual({
      versionId: KEPT.id,
      kind: 'layout',
      targetId: 'aaaaaaaaaaaa',
      name: 'Bench "top" drawer',
      cause: 'change',
      by: 'Desk Helper',
      created: '2026-12-06 14:03 UTC',
    });
  });

  it('gives data that passes its own schema', () => {
    const data = { versions: [describeVersion(KEPT)], keptMax: 50, keptDays: 30 };
    expect(versionsData.safeParse(data).success).toBe(true);
  });

  it('says for each version what the assistant did after the copy, with names as quoted data', () => {
    const versions = [
      describeVersion(KEPT),
      describeVersion({ ...KEPT, id: 'v2', cause: 'restore' }),
      describeVersion({ ...KEPT, id: 'v3', cause: 'delete', kind: 'design', name: 'Screw bin' }),
    ];
    const lines = formatVersions({ versions, keptMax: 50, keptDays: 30 }).split('\n');
    expect(lines[0]).toContain('3 kept versions, newest first');
    expect(lines[0]).toContain('50 at most, each for 30 days');
    expect(lines[1]).toBe(
      `- ${KEPT.id}: layout "Bench \\"top\\" drawer" (id aaaaaaaaaaaa), as it was before "Desk Helper" changed it on 2026-12-06 14:03 UTC.`
    );
    expect(lines[2]).toContain('restored an older version over it');
    expect(lines[3]).toContain('bin design "Screw bin"');
    expect(lines[3]).toContain('deleted it');
  });

  it('gives the summary that the assistant gave with a change, as quoted data', () => {
    const version = describeVersion({ ...KEPT, note: 'Add a bin for "M3" nuts' });
    expect(version.summary).toBe('Add a bin for "M3" nuts');
    expect(describeVersion(KEPT)).not.toHaveProperty('summary');
    const data = { versions: [version], keptMax: 50, keptDays: 30 };
    expect(versionsData.safeParse(data).success).toBe(true);
    expect(formatVersions(data).split('\n')[1]).toMatch(
      / UTC\. Its summary of the change: "Add a bin for \\"M3\\" nuts"$/
    );
  });

  it('counts one version as one', () => {
    const [first] = formatVersions({
      versions: [describeVersion(KEPT)],
      keptMax: 50,
      keptDays: 30,
    }).split('\n');
    expect(first.startsWith('1 kept version (the account keeps 50 at most')).toBe(true);
  });

  it('says that there is no version', () => {
    expect(formatVersions({ versions: [], keptMax: 50, keptDays: 30 })).toBe(
      'The account has no kept version.'
    );
  });

  it('refuses input fields that it does not know', () => {
    expect(listVersionsInput.safeParse({}).success).toBe(true);
    expect(listVersionsInput.safeParse({ targetId: 'aaaaaaaaaaaa' }).success).toBe(true);
    expect(listVersionsInput.safeParse({ layoutId: 'aaaaaaaaaaaa' }).success).toBe(false);
    expect(restoreVersionInput.safeParse({ versionId: '' }).success).toBe(false);
    expect(restoreVersionInput.safeParse({ versionId: 'v1', force: true }).success).toBe(false);
  });
});
