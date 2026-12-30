import type { LidCompatibilityId, LidConflictSection } from './lidCompatibility';

interface LidIssueFacts {
  /** Is there more to say behind a dot, in `binDesigner.lid.compat.{id}Detail`? */
  readonly hasDetail: boolean;
  /**
   * The feature section that badges its own header while this blocks the lid.
   * Only a blocker can have one, because `isLidBlockedBySection` skips warnings.
   */
  readonly section: LidConflictSection | null;
  /**
   * What happens to the click rail on the walls in the issue's `sides`.
   *
   * `none`: the issue names no wall. If it did, that wall would lose its rail.
   *
   * `advisory`: the wall is only where the conflict IS, and the rail stays. A
   * label tab, a divider, a knife slot or a window costs the rail its own span:
   * the rail builder cuts the run around it, and a wall ends up without a rail
   * only when no stretch is left. A verdict for the whole wall would throw the
   * stretches away before anything measured them. The two sliding issues are here
   * because a sliding lid has no rails, so their walls serve the message alone.
   *
   * `dropsRail`: the wall gets no rail in the PRINTED lid. A scoop does this,
   * because its ramp fills the pocket along the whole wall. The `*AllSides`
   * blockers do too, but they stop the lid anyway.
   */
  readonly sides: 'none' | 'advisory' | 'dropsRail';
  /**
   * Can one click resolve it? `fixIssue` in `useLidSection` does not compile
   * until it has a case for each `true`. Leave it false where the user has to
   * choose, such as which cutout to edit or how tall the bin becomes.
   *
   * `labelTabs` is false on purpose: its fix would delete every label on the bin
   * to win back a part of one wall's rail.
   */
  readonly fixable: boolean;
}

export const LID_ISSUE_FACTS = {
  slanted: { hasDetail: false, section: null, sides: 'none', fixable: false },
  lowFront: { hasDetail: false, section: null, sides: 'none', fixable: false },
  thickWalls: { hasDetail: false, section: null, sides: 'none', fixable: true },
  wallCutouts: { hasDetail: true, section: null, sides: 'advisory', fixable: true },
  wallCutoutsAllSides: { hasDetail: true, section: 'walls', sides: 'dropsRail', fixable: true },
  knifeSlots: { hasDetail: true, section: null, sides: 'advisory', fixable: false },
  openSides: { hasDetail: true, section: null, sides: 'advisory', fixable: false },
  wallPattern: { hasDetail: false, section: null, sides: 'none', fixable: true },
  shortBin: { hasDetail: false, section: null, sides: 'none', fixable: false },
  tallLidShortBin: { hasDetail: true, section: null, sides: 'none', fixable: false },
  tallDividerPieces: { hasDetail: true, section: 'dividerPieces', sides: 'none', fixable: true },
  cellMaskHoles: { hasDetail: true, section: null, sides: 'none', fixable: false },
  compartmentDividers: { hasDetail: true, section: null, sides: 'advisory', fixable: false },
  labelTabs: { hasDetail: true, section: null, sides: 'advisory', fixable: false },
  handles: { hasDetail: true, section: null, sides: 'advisory', fixable: true },
  handlesAllSides: { hasDetail: true, section: 'handles', sides: 'dropsRail', fixable: true },
  topDownCutoutsAtLip: { hasDetail: false, section: null, sides: 'none', fixable: false },
  scoopFillsLip: { hasDetail: true, section: null, sides: 'dropsRail', fixable: false },
  magnetsPolygonUnsupported: { hasDetail: true, section: null, sides: 'none', fixable: false },
  magnetTooDeepForBin: { hasDetail: true, section: null, sides: 'none', fixable: false },
  magnetBinTooSmall: { hasDetail: true, section: null, sides: 'none', fixable: false },
  // The stacking lip is a Base control, so that is where the badge belongs.
  slideFlushNeedsNoLip: { hasDetail: true, section: 'base', sides: 'none', fixable: true },
  slideUnbuildable: { hasDetail: true, section: null, sides: 'none', fixable: false },
  slideSlotConflict: { hasDetail: true, section: null, sides: 'none', fixable: true },
  slideFillTooHigh: { hasDetail: true, section: null, sides: 'none', fixable: true },
  slideInteriorBlocked: { hasDetail: true, section: null, sides: 'none', fixable: false },
  slideLongSpan: { hasDetail: true, section: null, sides: 'none', fixable: false },
  slideRimInterrupted: { hasDetail: true, section: null, sides: 'advisory', fixable: false },
  slideCatchThin: { hasDetail: true, section: null, sides: 'none', fixable: false },
  slideChannelInterrupted: { hasDetail: true, section: null, sides: 'advisory', fixable: false },
  slideWallPattern: { hasDetail: false, section: null, sides: 'none', fixable: false },
  hingeUnbuildable: { hasDetail: true, section: null, sides: 'none', fixable: false },
  hingeStackableTop: { hasDetail: true, section: null, sides: 'none', fixable: true },
  hingeSnapTooTall: { hasDetail: true, section: null, sides: 'none', fixable: false },
  hingeGripOnHinge: { hasDetail: true, section: null, sides: 'none', fixable: false },
} as const satisfies Record<LidCompatibilityId, LidIssueFacts>;

type FixableLidIssueId = {
  [Id in LidCompatibilityId]: (typeof LID_ISSUE_FACTS)[Id]['fixable'] extends true ? Id : never;
}[LidCompatibilityId];

export function isFixableLidIssue(id: LidCompatibilityId): id is FixableLidIssueId {
  return LID_ISSUE_FACTS[id].fixable;
}

// The lists are built here, not in the modules that use them: while a module
// loads, a value that it imports from another chunk can still be undefined.
const LID_ISSUE_IDS = Object.keys(LID_ISSUE_FACTS) as LidCompatibilityId[];

/** Notes already said in one line, so they have no `{id}Detail` behind a dot. */
export const LID_ISSUES_WITHOUT_DETAIL: ReadonlySet<LidCompatibilityId> = new Set(
  LID_ISSUE_IDS.filter((id) => !LID_ISSUE_FACTS[id].hasDetail)
);

/** Issues whose `sides` leave the rails of those walls alone. */
export const SIDES_ARE_ADVISORY: ReadonlySet<LidCompatibilityId> = new Set(
  LID_ISSUE_IDS.filter((id) => LID_ISSUE_FACTS[id].sides === 'advisory')
);

export const FIXABLE_IDS: ReadonlySet<LidCompatibilityId> = new Set(
  LID_ISSUE_IDS.filter(isFixableLidIssue)
);
