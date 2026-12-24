import { describe, it, expect } from 'vitest';
import type { TranslationVars } from '@/i18n';
import en from '@/i18n/locales/en';
import { interpolate } from '@/i18n/interpolate';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { classifyCommunityDescription } from '@/shared/utils/communityLowEffort';
import {
  PUBLISH_DESCRIPTION_MAX_LENGTH,
  descriptionDraftFacts,
  draftCommunityDescription,
} from '@/features/community/components/PublishDialog/descriptionDraft';
import type { DescriptionDraftInput } from '@/features/community/components/PublishDialog/descriptionDraft';

const t = (key: string, vars?: TranslationVars): string => interpolate(en[key] ?? key, vars);

const plainBin: DescriptionDraftInput = {
  kind: 'bin',
  gridSize: '1×1×3',
  millimetres: '42 × 42 × 21 mm',
  techniques: [],
  holds: '',
  locale: 'en',
};

const featuredBin: DescriptionDraftInput = {
  ...plainBin,
  gridSize: '2×3×6',
  millimetres: '84 × 126 × 42 mm',
  techniques: ['compartments', 'labelTab', 'scoop', 'handles'],
};

const assembly: DescriptionDraftInput = {
  ...plainBin,
  kind: 'assembly',
  gridSize: '3×2×4',
  millimetres: '126 × 84 × 28 mm',
};

describe('draftCommunityDescription', () => {
  it.each([
    ['a bin with no techniques', plainBin],
    ['a bin with several techniques', featuredBin],
    ['an assembly', assembly],
  ])('drafts a publishable description for %s, with or without holds', (_label, input) => {
    const bare = draftCommunityDescription(input, t);
    const withHolds = draftCommunityDescription({ ...input, holds: 'M3 screws' }, t);
    expect(classifyCommunityDescription(bare)).toBeNull();
    expect(classifyCommunityDescription(withHolds)).toBeNull();
    expect(Array.from(withHolds).length).toBeLessThanOrEqual(PUBLISH_DESCRIPTION_MAX_LENGTH);
    expect(bare).not.toContain('Holds');
    expect(withHolds).toContain('Holds: M3 screws.');
  });

  it('names the size, the millimetres and the features in one sentence', () => {
    const draft = draftCommunityDescription(
      { ...featuredBin, techniques: ['compartments', 'labelTab'], holds: 'Allen keys' },
      t
    );
    expect(draft).toBe(
      'A 2×3×6 Gridfinity bin (84 × 126 × 42 mm) with compartments and a label tab. Holds: Allen keys.'
    );
  });

  it('uses only the facts for a plain bin and an assembly', () => {
    expect(draftCommunityDescription(plainBin, t)).toBe(
      'A 1×1×3 Gridfinity bin (42 × 42 × 21 mm).'
    );
    expect(draftCommunityDescription(assembly, t)).toBe(
      'A 3×2×4 Gridfinity Workshop build (126 × 84 × 28 mm).'
    );
  });

  it('trims holds, caps it at 120 characters and drops a trailing full stop', () => {
    expect(draftCommunityDescription({ ...plainBin, holds: '  AA cells.  ' }, t)).toBe(
      'A 1×1×3 Gridfinity bin (42 × 42 × 21 mm). Holds: AA cells.'
    );
    const long = 'x'.repeat(200);
    const draft = draftCommunityDescription({ ...plainBin, holds: long }, t);
    expect(draft).toContain(`Holds: ${'x'.repeat(120)}.`);
    expect(draft).not.toContain('x'.repeat(121));
  });

  it('treats whitespace-only holds as empty', () => {
    expect(draftCommunityDescription({ ...plainBin, holds: '   ' }, t)).toBe(
      draftCommunityDescription(plainBin, t)
    );
  });
});

describe('descriptionDraftFacts', () => {
  it('reads the size and techniques from bin params', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 3,
      height: 6,
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    };
    expect(descriptionDraftFacts(params, null)).toEqual({
      kind: 'bin',
      gridSize: '2×3×6',
      millimetres: '84 × 126 × 42 mm',
      techniques: ['scoop'],
    });
  });

  it('returns null without a design', () => {
    expect(descriptionDraftFacts(undefined, null)).toBeNull();
  });
});
