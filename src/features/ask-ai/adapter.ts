import type { PreparedCall } from '@/agent/client/session';
import type { CheckFinding } from '@/agent/contract';
import type { OpenDesign } from '@/agent/reader/designs';

/** The tool on screen has nothing that its checks can run on, such as a tool rack or a shared layout. */
export class CheckUnavailable extends Error {
  constructor() {
    super('There is nothing to check here.');
    this.name = 'CheckUnavailable';
  }
}

/**
 * What one tool of the app gives Ask AI. The shell holds one adapter for each
 * tool, because only the shell may import the tools' features, and it loads
 * each one with its tool.
 */
export interface AskAiAdapter {
  /** Resolves once the tool's own code has loaded, for a tool whose adapter loads apart. */
  ready?(): Promise<void>;
  /** The page value for the part of the tool on screen now, which the server words. */
  place(): string;
  /** The design that the bin designer shows, for read_my_design; null in the other tools. */
  openDesign(): OpenDesign | null;
  /** Shows a proposed change in the tool until `clearPreview`; nothing is stored. */
  preview?(call: PreparedCall): void;
  clearPreview?(): void;
  /** The tool's own checks, for /check. */
  check?(): Promise<readonly CheckFinding[]>;
}
