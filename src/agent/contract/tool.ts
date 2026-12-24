import type { DesignExportFormat } from '@/shared/plan/designLink';
import type { PlanView } from './planLayout';
import type { DrawerFitData, PlanLayoutData } from './results';

/** What every tool handler gets from the door that runs it. */
export interface ToolContext {
  /** The door saves the plan itself, with the designs of its bins with no stacking lip. */
  readonly savesPlan?: boolean;
  /** The app origin that links in a result point to. */
  readonly origin: string;
  /**
   * A download link that makes a print file on the server, or null when the
   * door makes none. A door without it gives no download link. The file is a
   * bin design file, or a layout file for its baseplate or its whole export.
   */
  readonly printFileLink?: (
    file: string,
    format: DesignExportFormat,
    kind: PrintFileKind
  ) => Promise<string | null>;
  /** `printFileLink` made the file already and gives its path on this computer. */
  readonly printFilesOnDisk?: boolean;
  /**
   * The photos of each scan that is still open, by scan id: the SVG that its
   * page sent for each one, oldest first. A door without it reads no scan.
   */
  readonly scanPhotos?: (
    scans: readonly string[]
  ) => Promise<ReadonlyMap<string, readonly string[]>>;
}

export type PrintFileKind = 'bin' | 'baseplate' | 'layout';

export interface ToolOutput<Data = unknown> {
  readonly isError: boolean;
  /** Text for the model. */
  readonly content: string;
  /** The same result for code. A result with `isError` has none. */
  readonly data?: Data;
}

export interface DrawerFitOutput extends ToolOutput<DrawerFitData> {
  /**
   * The `?drawer=` link, or null when no whole-unit grid fits: the link opens
   * whole units only. Kept out of `content`: each door decides whether the
   * model sees it.
   */
  readonly drawerLink: string | null;
}

export interface PlanLayoutOutput extends ToolOutput<PlanLayoutData> {
  readonly plan: PlanView | null;
}
