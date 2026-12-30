import type { ChangeFinding, CheckCode } from '@/agent/contract';
import type { TFunction } from '@/i18n';

const LABEL_KEYS: Readonly<Record<CheckCode, string>> = {
  binsOverlap: 'askAi.finding.binsOverlap',
  binOutOfDrawer: 'askAi.finding.binOutOfDrawer',
  binTooTall: 'askAi.finding.binTooTall',
  binsInStash: 'askAi.finding.binsInStash',
  binsOverBed: 'askAi.finding.binsOverBed',
  binsSplitForBed: 'askAi.finding.binsSplitForBed',
  binSlantMismatch: 'askAi.finding.binSlantMismatch',
  binSlantPastDrawer: 'askAi.finding.binSlantPastDrawer',
  binSlantUnsupported: 'askAi.finding.binSlantUnsupported',
  binBaseUnsupported: 'askAi.finding.binBaseUnsupported',
  binDesignDeleted: 'askAi.finding.binDesignDeleted',
  binDesignSizeMismatch: 'askAi.finding.binDesignSizeMismatch',
  binDesignEdgeMismatch: 'askAi.finding.binDesignEdgeMismatch',
  gridOverDrawer: 'askAi.finding.gridOverDrawer',
  binOverCeiling: 'askAi.finding.binOverCeiling',
  binHeightNonStandard: 'askAi.finding.binHeightNonStandard',
  binSlantSteep: 'askAi.finding.binSlantSteep',
  sizeOutOfRange: 'askAi.finding.sizeOutOfRange',
  featureUnavailable: 'askAi.finding.featureUnavailable',
  lidIssue: 'askAi.finding.lidIssue',
  needsSplit: 'askAi.finding.needsSplit',
  partOverBed: 'askAi.finding.partOverBed',
  pieceOverBed: 'askAi.finding.pieceOverBed',
  plateOverDrawer: 'askAi.finding.plateOverDrawer',
  paddingIgnored: 'askAi.finding.paddingIgnored',
  stackPrintBlocked: 'askAi.finding.stackPrintBlocked',
  snapClipTooThin: 'askAi.finding.snapClipTooThin',
  seamsWithoutConnector: 'askAi.finding.seamsWithoutConnector',
  mountMagnetsTooDeep: 'askAi.finding.mountMagnetsTooDeep',
  floorRaiseCutShort: 'askAi.finding.floorRaiseCutShort',
  pocketsMeet: 'askAi.finding.pocketsMeet',
  pocketThinWall: 'askAi.finding.pocketThinWall',
  pocketInWall: 'askAi.finding.pocketInWall',
  pocketUnderLip: 'askAi.finding.pocketUnderLip',
  pocketThinFloor: 'askAi.finding.pocketThinFloor',
  pocketThinIsland: 'askAi.finding.pocketThinIsland',
  pocketOffFloor: 'askAi.finding.pocketOffFloor',
  pocketCutShort: 'askAi.finding.pocketCutShort',
  pocketSocketSkipped: 'askAi.finding.pocketSocketSkipped',
  pocketsUnchecked: 'askAi.finding.pocketsUnchecked',
  pocketsTooMany: 'askAi.finding.pocketsTooMany',
  pocketsTooClose: 'askAi.finding.pocketsTooClose',
  pocketNearWall: 'askAi.finding.pocketNearWall',
  pocketsOverlap: 'askAi.finding.pocketsOverlap',
  pocketPastWall: 'askAi.finding.pocketPastWall',
};

export interface FindingRow {
  readonly key: string;
  readonly problem: boolean;
  readonly label: string;
  readonly added: boolean;
}

const SIZE_KEYS: Readonly<Partial<Record<string, string>>> = {
  width: 'common.width',
  depth: 'common.depth',
  height: 'common.height',
};

function findingLabel({ code, key, value, nearestStep }: ChangeFinding, t: TFunction): string {
  const size = key === undefined ? undefined : SIZE_KEYS[key];
  return size === undefined || value === undefined || nearestStep === undefined
    ? t(LABEL_KEYS[code])
    : t('askAi.finding.sizeOffStep', { size: t(size), value, step: nearestStep });
}

export function findingRows(findings: readonly ChangeFinding[], t: TFunction): FindingRow[] {
  return findings
    .map((finding, i) => ({
      key: `${finding.code}.${i}`,
      problem: finding.severity === 'problem',
      label: findingLabel(finding, t),
      added: finding.added,
    }))
    .sort((a, b) => Number(b.problem) - Number(a.problem));
}
