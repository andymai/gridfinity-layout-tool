import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { AskedPart } from '@/shared/askAi/askAiEntry';
import type { Mutations } from '@/shared/contexts';
import type {
  ChangeChecks,
  ChangeFinding,
  CheckFinding,
  OnScreen,
  PlateSplit,
} from '@/agent/contract';
import type { StarterId } from '@/agent/contract/askFacts';
import type { BaseplateScreen } from '@/agent/contract/baseplateScreen';
import type { AppliedBuild } from '@/agent/contract/designScreen';
import type { LayoutShot } from '@/agent/contract/layoutPicture';
import type { LayoutScreen } from '@/agent/contract/layoutScreen';
import type { BinDesignsPlan } from '@/agent/reader/binDesigns';
import type { OpenDesign } from '@/agent/reader/designs';
import type { MergeCheckOf } from '@/agent/reader/mergeRead';
import type { Result, StorageError } from '@/core/result';
import type { Layout, StoredBaseplateParams } from '@/core/types';

/** The grid shift lives on the drawer, not in the params, so a plate carries both. */
export interface BaseplatePlate {
  readonly params: StoredBaseplateParams;
  readonly gridShift: { readonly x: number; readonly y: number };
  /** A layout setting, not a plate one, so a change that turns it on must carry it to the checks. */
  readonly lowProfileBase: boolean;
}

/** The tool on screen has nothing that its checks can run on, such as a tool rack or a shared layout. */
export class CheckUnavailable extends Error {
  constructor() {
    super('There is nothing to check here.');
    this.name = 'CheckUnavailable';
  }
}

/**
 * How the tool stands, as far as the starters of a new chat go. `other` is a
 * tool with nothing that Ask AI can check or change.
 */
export type AskAiSituation =
  | 'default'
  | 'other'
  | 'empty'
  | 'stash'
  | 'pockets'
  | 'split'
  | 'failed';

export type LayoutChangeCheck = (proposed: Layout, live: Layout) => ChangeChecks;

export interface SituationSource {
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: () => AskAiSituation;
  /** The work that the checks run on: another object after each edit. */
  readonly subject?: () => unknown;
  /** False for a starter whose change this work has already, or cannot take. */
  readonly fits?: (id: StarterId) => boolean;
}

/**
 * What one tool of the app gives Ask AI. The shell holds one adapter for each
 * tool, because only the shell may import the tools' features, and it loads
 * each one with its tool.
 */
export interface AskAiAdapter {
  /** Resolves once the tool's own code has loaded, for a tool whose adapter loads apart. */
  ready?(): Promise<void>;
  /** The tool's own adapter once its code has loaded, for a tool whose adapter loads apart. */
  loaded?(): AskAiAdapter | null;
  /** Resolves once the tool holds the work that it shows, for a tool that loads its work after it opens. */
  settled?(): Promise<void>;
  /** The page value for the part of the tool on screen now, which the server words. */
  place(): string;
  /**
   * The design that the bin designer shows, for read_my_design; null in the other tools.
   * `askedAt` counts in place of the part that is selected now.
   */
  openDesign(askedAt?: AskedPart): OpenDesign | null;
  /** What the tool shows that its read names, with no content, for the hint with each question. */
  onScreen?(): OnScreen | undefined;
  /** What the baseplate tool shows, for read_my_baseplate; absent in the other tools. */
  baseplateScreen?(askedAt?: AskedPart): BaseplateScreen | null;
  /** What the layout editor shows, for read_my_layout; absent in the other tools. */
  layoutScreen?(): LayoutScreen | null;
  /** A picture of the whole layout grid at the reader's zoom, for see_layout; absent in the other tools. */
  seeLayout?(signal?: AbortSignal): Promise<LayoutShot>;
  /** Shows a proposed change in the tool until `clearPreview`; nothing is stored. */
  preview?(call: PreparedCall): void;
  clearPreview?(): void;
  /** The tool's own checks, for /check. */
  check?(): Promise<readonly CheckFinding[]>;
  /**
   * Whether a pack puts the pockets of the open design in a smaller bin, for
   * its starter. It runs a moment after an edit, with the checks; a search that
   * fails or would block the page hides the starter.
   */
  packsSmaller?(): Promise<boolean>;
  /** Undefined when the checks did not load, which the adapter reports. */
  loadLayoutCheck?(): Promise<LayoutChangeCheck | undefined>;
  /**
   * The baseplate's checks of `after`, each finding marked when `before` lacks
   * it, for the card of a baseplate change and its applied result.
   */
  checkChange?: (
    after: BaseplatePlate,
    before: BaseplatePlate
  ) => { findings: ChangeFinding[] } | { checksFailed: true };
  plateShaped?: (layout: Layout) => boolean;
  situation?: SituationSource;
  /** Prepares a change of the tool's own kind for its card, or null for a call it does not take. */
  prepareChange?(call: BrowserCall): Promise<PreparedCall | null>;
  /** Applies a change of the tool's own kind that the reader approved, as the data for the model. */
  applyChange?(call: PreparedCall, mutations: Mutations, signal?: AbortSignal): Promise<unknown>;
  /**
   * Waits for the tool's build of a change that it applied, for the result that
   * goes to the model. The signal ends the wait early.
   */
  appliedBuild?(call: PreparedCall, signal: AbortSignal): Promise<AppliedBuild | undefined>;
}

/** How the preview of a waiting change builds in its tool. */
export type ChangeBuild = 'building' | 'built' | 'failed';

/**
 * A change kind whose tool keeps its own state: the build of the preview that
 * a card shows, and the Undo of an Applied row. The shell names the owner
 * when the tool's code loads; each read gives a value that a render can keep.
 */
/** The design that a change is for: its id, and its editor session, which tells two unsaved designs apart. */
export interface DesignRef {
  readonly designId: string | null;
  readonly session?: number | null;
}

export interface ChangeOwner {
  subscribe(listener: () => void): () => void;
  /** The build of the preview that waits for the reader, or null when none shows. */
  build(): ChangeBuild | null;
  buildError(): string | null;
  canUndo(callId: string): boolean;
  undone?(callId: string): boolean | null;
  /** Resolves true once the change is back as it was. */
  undo(callId: string): boolean | Promise<boolean>;
}

const owners = new Map<string, ChangeOwner>();

/** Whether the bin designer shows a design now. The designer's adapter gives it when it loads. */
export interface DesignOnScreen {
  subscribe(listener: () => void): () => void;
  shows(design: DesignRef): boolean;
  /** Whether the open design is still the one of this editor session, also after its first save. */
  inSession(session: number | null): boolean;
}

let designOnScreen: DesignOnScreen | null = null;
const sourceListeners = new Set<() => void>();

export function registerDesignOnScreen(source: DesignOnScreen): void {
  designOnScreen = source;
  for (const listener of sourceListeners) listener();
}

/** Calls the listener when the open design changes, and when the source arrives after a render. */
export function subscribeDesignOnScreen(listener: () => void): () => void {
  let stop = designOnScreen?.subscribe(listener) ?? null;
  const arrived = (): void => {
    stop?.();
    stop = designOnScreen?.subscribe(listener) ?? null;
    listener();
  };
  sourceListeners.add(arrived);
  return () => {
    sourceListeners.delete(arrived);
    stop?.();
  };
}

export const designShown = (design: DesignRef): boolean => designOnScreen?.shows(design) ?? false;

/** The design on screen is this one, or this one saved for the first time since. */
export const designOrItsSave = ({ designId, session = null }: DesignRef): boolean =>
  designShown({ designId, session }) ||
  (designId === null && (designOnScreen?.inSession(session) ?? false));

export function registerChangeOwner(tool: string, owner: ChangeOwner): void {
  owners.set(tool, owner);
}

export const changeOwnerOf = (tool: string): ChangeOwner | undefined => owners.get(tool);

export interface DesignRenamer {
  /** False when the saved design no longer has the name `from`, and nothing changed. */
  rename(id: string, name: string, from: string): Promise<Result<boolean, StorageError>>;
  nameOf(id: string): string | null;
  subscribe(listener: () => void): () => void;
}

let designRenamer: (() => Promise<DesignRenamer>) | null = null;

export function registerDesignRenamer(load: (() => Promise<DesignRenamer>) | null): void {
  designRenamer = load;
}

export const loadDesignRenamer = (): Promise<DesignRenamer | null> =>
  designRenamer?.() ?? Promise.resolve(null);

export interface SavedItem {
  readonly id: string;
  readonly name: string;
}

export interface DeletableDesign extends SavedItem {
  /** What gives the size: the params of a bin, or the envelope and structure of another item. */
  readonly kind?: unknown;
  readonly params?: { readonly width: number; readonly depth: number; readonly height: number };
  readonly envelope?: unknown;
  readonly structure?: unknown;
  /** Milliseconds, as the design store has it. */
  readonly modified: number;
  /** The design that this variant follows. */
  readonly variantOf: string | null;
}

/** The saved bin designs and baseplates. Only the shell may import their features. */
export interface ItemManager {
  baseplates(): readonly SavedItem[];
  /**
   * `shared`: a layout other than the open one uses this baseplate. `stashed`: the bins of the
   * open layout that it moves to the stash. Null when the baseplate does not load.
   */
  baseplateUse(id: string): Promise<{ readonly shared: boolean; readonly stashed: number } | null>;
  /**
   * Waits for the open design's saves. `unsaved`: its last edit did not save. `draft`: an edited
   * bin that has no saved design is open, which leaving the designer can lose.
   */
  settleDesign(): Promise<'settled' | 'unsaved' | 'draft'>;
  /** Null when the open design's last edit did not save, or after a stop. */
  duplicateDesign(
    id: string,
    name: string,
    signal?: AbortSignal
  ): Promise<Result<SavedItem | null, StorageError>>;
  duplicateBaseplate(id: string, name: string): Promise<Result<SavedItem | null, StorageError>>;
  /**
   * Resolves once the designer holds the design. `unsaved` keeps the open one, whose last edit
   * did not save, `draft` keeps an edited bin that has no saved design, and `left` means that
   * the designer did not get to it.
   */
  openDesign(
    id: string,
    signal?: AbortSignal
  ): Promise<Result<'open' | 'unsaved' | 'draft' | 'left' | 'stopped', StorageError>>;
  /** The design that the bin designer holds, also while another tool is on screen. */
  heldDesign(): string | null;
  deletableDesigns(): Promise<Result<readonly DeletableDesign[], StorageError>>;
  /**
   * Deletes a design that still has this time and that the designer does not hold, while `stays`
   * is true right before the delete.
   * Resolves to the step that puts it back, or to null when the design moved on.
   */
  deleteDesign(
    id: string,
    modified: number,
    stays: () => boolean
  ): Promise<Result<(() => Promise<Result<unknown, StorageError>>) | null, StorageError>>;
  /**
   * The baseplate that the open layout uses after it. Null when the reader moved on first, or when
   * `stays` was false right before the write. `unsaved` keeps the earlier baseplate, whose last
   * edit did not save.
   */
  chooseBaseplate(
    id: string,
    mutations: Pick<Mutations, 'setActiveBaseplate'>,
    stays: () => boolean
  ): Promise<Result<SavedItem | 'unsaved' | null, StorageError>>;
}

let itemManager: (() => Promise<ItemManager>) | null = null;

export function registerItemManager(load: (() => Promise<ItemManager>) | null): void {
  itemManager = load;
}

export const loadItemManager = (): Promise<ItemManager | null> =>
  itemManager?.() ?? Promise.resolve(null);

export type MadeBinDesigns =
  | {
      readonly kind: 'linked';
      readonly designs: number;
      readonly bins: number;
      readonly left: number;
    }
  | { readonly kind: 'failed' }
  | { readonly kind: 'none'; readonly left: number };

export interface MakeOptions {
  readonly signal?: AbortSignal;
  /** Asked right before the links. With it, the bins get all of the planned designs or none. */
  readonly isCurrent?: () => boolean;
  /** Runs in the tick of the links, while their undo step is the newest one. */
  readonly onLinked?: () => void;
}

/** Makes the plain designs that a layout's bins lack. The layout export window runs the same code. */
export interface BinDesignMaker {
  /** `key` differs for two plans that make other designs, or link other bins, at the same sizes. */
  plan(layout: Layout): BinDesignsPlan & { readonly key: string };
  /** Links the bins as one undo step. Rejects after a stop, with nothing kept. */
  create(
    mutations: Pick<Mutations, 'updateBin'>,
    nameEdge: (name: string) => string,
    options?: MakeOptions
  ): Promise<MadeBinDesigns>;
}

let binDesignMaker: (() => Promise<BinDesignMaker>) | null = null;

export function registerBinDesignMaker(load: (() => Promise<BinDesignMaker>) | null): void {
  binDesignMaker = load;
}

export const loadBinDesignMaker = (): Promise<BinDesignMaker | null> =>
  binDesignMaker?.() ?? Promise.resolve(null);

/** The baseplate page's split of a layout's plate. Only the shell may import the baseplate feature. */
export type PlateSplitOf = (layout: Layout) => PlateSplit;

let plateSplitOf: (() => Promise<PlateSplitOf>) | null = null;

export function registerPlateSplit(load: (() => Promise<PlateSplitOf>) | null): void {
  plateSplitOf = load;
}

export const loadPlateSplit = (): Promise<PlateSplitOf | null> =>
  plateSplitOf?.() ?? Promise.resolve(null);

let mergeCheckOf: (() => Promise<MergeCheckOf>) | null = null;

export function registerMergeCheck(load: (() => Promise<MergeCheckOf>) | null): void {
  mergeCheckOf = load;
}

export const loadMergeCheck = (): Promise<MergeCheckOf | null> =>
  mergeCheckOf?.() ?? Promise.resolve(null);
