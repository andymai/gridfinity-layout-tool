import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { listDesigns, useDesignerStore } from '@/features/bin-designer';

// What the design and pocket changes share: the open design, its identity and the Undo records.

export type Settings = Record<string, unknown>;

/** The open design, when the bin designer shows a parametric bin. */
export function openBin(): { id: string | null; session: number; params: Settings } | null {
  const state = useDesignerStore.getState();
  if (state.itemKind !== 'bin') return null;
  return {
    id: state.currentDesignId,
    session: state.designSession,
    params: state.params as unknown as Settings,
  };
}

/**
 * Whether the design is a variant, which its parent sets, and how many placed
 * bins link to its own variants, which a save of it rewrites. A variant whose
 * parent is gone is an ordinary design, as the designer's variant lock has it.
 */
export async function variantsOf(
  id: string | null
): Promise<{ variant: boolean; variantBins: number }> {
  if (id === null) return { variant: false, variantBins: 0 };
  const designs = await listDesigns();
  if (!isOk(designs)) return { variant: false, variantBins: 0 };
  const ids = new Set(designs.value.map((design) => design.id as string));
  const parent = designs.value.find((design) => design.id === id)?.variantOf;
  const variants = new Set<string>(
    designs.value.filter((design) => design.variantOf === id).map((design) => design.id)
  );
  const { layout } = useLayoutStore.getState();
  const variantBins = layout.bins.filter(
    (bin) => bin.linkedDesignId !== undefined && variants.has(bin.linkedDesignId)
  ).length;
  return { variant: parent !== undefined && ids.has(parent), variantBins };
}

export const summaryOf = (input: unknown): string => {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary : '';
};

export const identityOf = (state: ReturnType<typeof useDesignerStore.getState>): string =>
  `${state.currentDesignId ?? ''}:${state.itemKind}:${state.designSession}`;

/** No edit reached the open design since `open` was read. */
export const sameParams = (open: ReturnType<typeof openBin>): boolean =>
  (openBin()?.params ?? null) === (open?.params ?? null);

/** The open design is the one that the card was for: its id, and its session for an unsaved one. */
export const sameDesign = (
  open: ReturnType<typeof openBin>,
  data: Pick<DesignCallData, 'designId' | 'session'>
): boolean => open !== null && open.id === data.designId && open.session === data.session;

export interface DesignUndo {
  /** Null for a design that had no id yet; the designer's history alone then says it is on top. */
  readonly designId: string | null;
  readonly step: number | undefined;
  /** The layout undo step of the linked-bin resize, when one ran. */
  readonly layoutStep: number | null;
  readonly unlinks?: boolean;
  readonly wentBack?: boolean;
}

export const undos = new Map<string, DesignUndo>();

export function stepFrom(before: unknown): number | undefined {
  const newest = useDesignerStore.getState().history.past.at(-1);
  return newest?.params === before ? newest?.step : undefined;
}
