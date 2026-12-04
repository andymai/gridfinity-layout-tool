import type { PlanView } from './planLayout';
import type { DrawerFitData, PlanLayoutData } from './results';

/** What every tool handler gets from the door that runs it. */
export interface ToolContext {
  /** The app origin that links in a result point to. */
  readonly origin: string;
}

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
