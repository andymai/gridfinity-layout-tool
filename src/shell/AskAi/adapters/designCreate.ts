import type { ProposeDesignChangesData } from '@/agent/contract';
import { isOk } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { loadDesign, saveDesign } from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { registerDesign } from '@/features/bin-designer/store/customBinRegistry';
import {
  buildDesignerUrl,
  dispatchSyntheticPopstate,
  isDesignerPath,
} from '@/shared/hooks/useDesignerRouting';
import { openBin, sameDesign } from './designCallShared';
import type { Settings } from './designCallShared';

type Kept = Pick<SavedDesign, 'exportFileNameConfig' | 'tags' | 'lineage'>;

const refused = (
  reason: string,
  made: readonly { name: string; designId: string }[] = []
): ProposeDesignChangesData => ({
  outcome: 'refused',
  path: null,
  reason,
  ...(made.length > 0 ? { made: [...made] } : {}),
});

const MOVED = refused(
  'Nothing changed: the reader opened another design or left the bin designer before the copy saved.'
);

async function keptOf(source: DesignCallData | null): Promise<Kept> {
  if (source === null || source.designId === null) return { exportFileNameConfig: null };
  const loaded = await loadDesign(toDesignId(source.designId));
  if (!isOk(loaded)) return { exportFileNameConfig: null };
  const { exportFileNameConfig, tags, lineage } = loaded.value;
  return { exportFileNameConfig, tags, lineage };
}

export interface NewDesign {
  readonly name: string;
  readonly params: Settings;
}

export async function createDesign(
  designs: readonly NewDesign[],
  source: DesignCallData | null,
  signal?: AbortSignal
): Promise<ProposeDesignChangesData> {
  const designer = isDesignerPath();
  const stays = (): boolean =>
    source === null || (sameDesign(openBin(), source) && isDesignerPath() === designer);
  if (!(await settleDesignSaves())) {
    return refused(
      'The edits to the open design did not save, so the app made no new design. Nothing changed.'
    );
  }
  if (!stays()) return MOVED;
  const kept = await keptOf(source);
  if (!stays()) return MOVED;
  // The last check: a card with more designs makes all of them, also when Stop comes between two.
  signal?.throwIfAborted();
  const made: { name: string; designId: string }[] = [];
  for (const design of designs) {
    const saved = await saveDesign({
      ...kept,
      name: design.name,
      params: design.params as unknown as BinParams,
      thumbnail: null,
    });
    if (!isOk(saved)) {
      return refused(`The app could not save the new design ${JSON.stringify(design.name)}.`, made);
    }
    registerDesign(saved.value);
    made.push({ name: design.name, designId: saved.value.id });
  }
  const first = made.at(0)?.designId;
  if (first === undefined) return refused('The card held no design to make.');
  if (!stays()) {
    return refused(
      'The app did not open the new design: the reader opened another design or left the bin designer while it saved.',
      made
    );
  }
  window.history.pushState({ designId: first }, '', buildDesignerUrl(first));
  dispatchSyntheticPopstate();
  return {
    outcome: 'applied',
    created: true,
    designId: first,
    ...(made.length > 1 ? { designIds: made.map((design) => design.designId) } : {}),
    resized: 0,
    unlinked: 0,
  };
}
