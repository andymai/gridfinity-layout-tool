import type { ProposeDesignChangesData } from '@/agent/contract';
import { isOk } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { loadDesign, saveDesign } from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import {
  buildDesignerUrl,
  dispatchSyntheticPopstate,
  isDesignerPath,
} from '@/shared/hooks/useDesignerRouting';
import { openBin, sameDesign } from './designCallShared';
import type { Settings } from './designCallShared';

type Kept = Pick<SavedDesign, 'exportFileNameConfig' | 'tags' | 'lineage'>;

const refused = (reason: string): ProposeDesignChangesData => ({
  outcome: 'refused',
  path: null,
  reason,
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

export async function createDesign(
  name: string,
  params: Settings,
  source: DesignCallData | null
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
  const saved = await saveDesign({
    ...kept,
    name,
    params: params as unknown as BinParams,
    thumbnail: null,
  });
  if (!isOk(saved)) return refused('The app could not save the new design.');
  if (!stays()) {
    return refused(
      `The app saved the copy with the id ${JSON.stringify(saved.value.id)}, but did not open it: the reader opened another design or left the bin designer meanwhile.`
    );
  }
  window.history.pushState({ designId: saved.value.id }, '', buildDesignerUrl(saved.value.id));
  dispatchSyntheticPopstate();
  return {
    outcome: 'applied',
    created: true,
    designId: saved.value.id,
    resized: 0,
    unlinked: 0,
  };
}
