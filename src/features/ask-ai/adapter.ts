import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { Mutations } from '@/shared/contexts';
import type { ChangeChecks, CheckFinding } from '@/agent/contract';
import type { OpenDesign } from '@/agent/reader/designs';
import type { Layout } from '@/core/types';

/** The tool on screen has nothing that its checks can run on, such as a tool rack or a shared layout. */
export class CheckUnavailable extends Error {
  constructor() {
    super('There is nothing to check here.');
    this.name = 'CheckUnavailable';
  }
}

/**
 * How the tool stands, as far as the starters of a new chat go. `other` is a
 * tool with nothing that Ask AI can check, so no starter runs /check there.
 */
export type AskAiSituation =
  | 'default'
  | 'other'
  | 'empty'
  | 'stash'
  | 'pockets'
  | 'split'
  | 'failed';

/** The checks of a proposed layout, each finding that the live layout lacks marked as added. */
export type LayoutChangeCheck = (proposed: Layout, live: Layout) => ChangeChecks;

export interface SituationSource {
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: () => AskAiSituation;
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
  /** The design that the bin designer shows, for read_my_design; null in the other tools. */
  openDesign(): OpenDesign | null;
  /** Shows a proposed change in the tool until `clearPreview`; nothing is stored. */
  preview?(call: PreparedCall): void;
  clearPreview?(): void;
  /** The tool's own checks, for /check. */
  check?(): Promise<readonly CheckFinding[]>;
  /**
   * Loads the checks of a layout change, which run synchronously once loaded,
   * so a card can run them again on each live edit.
   */
  checkChange?(): Promise<LayoutChangeCheck>;
  situation?: SituationSource;
  /** Prepares a change of the tool's own kind for its card, or null for a call it does not take. */
  prepareChange?(call: BrowserCall): Promise<PreparedCall | null>;
  /** Applies a change of the tool's own kind that the reader approved, as the data for the model. */
  applyChange?(call: PreparedCall, mutations: Mutations): Promise<unknown>;
}

/** How the preview of a waiting change builds in its tool. */
export type ChangeBuild = 'building' | 'built' | 'failed';

/**
 * A change kind whose tool keeps its own state: the build of the preview that
 * a card shows, and the Undo of an Applied row. The shell names the owner
 * when the tool's code loads; each read gives a value that a render can keep.
 */
export interface ChangeOwner {
  subscribe(listener: () => void): () => void;
  /** The build of the preview that waits for the reader, or null when none shows. */
  build(): ChangeBuild | null;
  buildError(): string | null;
  canUndo(callId: string): boolean;
  undo(callId: string): void;
}

const owners = new Map<string, ChangeOwner>();

export function registerChangeOwner(tool: string, owner: ChangeOwner): void {
  owners.set(tool, owner);
}

export const changeOwnerOf = (tool: string): ChangeOwner | undefined => owners.get(tool);
