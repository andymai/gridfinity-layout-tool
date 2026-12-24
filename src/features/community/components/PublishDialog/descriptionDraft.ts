import type { TFunction } from '@/i18n';
import type { BinParams } from '@/shared/types/bin';
import type { ExampleTechnique } from '@/shared/types/exampleTechniques';
import { deriveTechniques } from '@/shared/utils/communityTechniques';
import {
  formatAssemblyGridSize,
  formatAssemblyMillimetres,
  formatGridSize,
  formatMillimetres,
} from '@/features/community/components/PublishDialog/publishSummary';
import type { PublishAssemblyContent } from '@/features/community/components/PublishDialog/publishSummary';

export const PUBLISH_DESCRIPTION_MAX_LENGTH = 500;
export const PUBLISH_HOLDS_MAX_LENGTH = 120;

export interface DescriptionDraftInput {
  kind: 'bin' | 'assembly';
  gridSize: string;
  millimetres: string;
  techniques: readonly ExampleTechnique[];
  holds: string;
  locale: string;
}

const FEATURE_KEYS: Partial<Record<ExampleTechnique, string>> = {
  compartments: 'community.publish.draft.feature.compartments',
  wallCutouts: 'community.publish.draft.feature.wallCutouts',
  scoop: 'community.publish.draft.feature.scoop',
  interiorFillet: 'community.publish.draft.feature.interiorFillet',
  labelTab: 'community.publish.draft.feature.labelTab',
  slotted: 'community.publish.draft.feature.slotted',
  lid: 'community.publish.draft.feature.lid',
  handles: 'community.publish.draft.feature.handles',
  customShape: 'community.publish.draft.feature.customShape',
  wallPattern: 'community.publish.draft.feature.wallPattern',
};

function truncate(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('');
}

function normalizeHolds(raw: string): string {
  return truncate(raw.trim(), PUBLISH_HOLDS_MAX_LENGTH)
    .trim()
    .replace(/[.。．!！]+$/u, '')
    .trim();
}

export function descriptionDraftFacts(
  params: BinParams | undefined,
  assembly: PublishAssemblyContent | null | undefined
): Omit<DescriptionDraftInput, 'holds' | 'locale'> | null {
  if (params !== undefined) {
    return {
      kind: 'bin',
      gridSize: formatGridSize(params),
      millimetres: formatMillimetres(params),
      techniques: deriveTechniques(params),
    };
  }
  if (assembly) {
    return {
      kind: 'assembly',
      gridSize: formatAssemblyGridSize(assembly),
      millimetres: formatAssemblyMillimetres(assembly),
      techniques: [],
    };
  }
  return null;
}

function featureList(input: DescriptionDraftInput, t: TFunction): string {
  const phrases = input.techniques.flatMap((technique) => {
    const key = FEATURE_KEYS[technique];
    return key === undefined ? [] : [t(key)];
  });
  if (phrases.length === 0) return '';
  return new Intl.ListFormat(input.locale, { type: 'conjunction' }).format(phrases);
}

export function draftCommunityDescription(input: DescriptionDraftInput, t: TFunction): string {
  const size = input.gridSize;
  const millimetres = input.millimetres;
  const features = input.kind === 'bin' ? featureList(input, t) : '';
  const facts =
    input.kind === 'assembly'
      ? t('community.publish.draft.assembly', { size, millimetres })
      : features === ''
        ? t('community.publish.draft.bin', { size, millimetres })
        : t('community.publish.draft.binWith', { size, millimetres, features });
  const holds = normalizeHolds(input.holds);
  const draft = holds === '' ? facts : t('community.publish.draft.withHolds', { facts, holds });
  return truncate(draft, PUBLISH_DESCRIPTION_MAX_LENGTH).trim();
}
