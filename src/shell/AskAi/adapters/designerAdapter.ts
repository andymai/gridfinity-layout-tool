import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types/designerState';

/** The part of the bin designer on screen, as the page value that the server words. */
export function designerPlace(state: Pick<DesignerState, 'params' | 'ui'>): string {
  const { ui, params } = state;
  // As DesignerPage decides: the editor shows for a lid, or for a solid bin.
  if (ui.cutoutEditorOpen && (ui.cutoutTarget === 'lid' || params.style === 'solid')) {
    return ui.cutoutTarget === 'lid' ? 'app/designer/cutouts/lid' : 'app/designer/cutouts';
  }
  return `app/designer/${ui.activeCategory}`;
}

export const designerAdapter: AskAiAdapter = {
  place: () => designerPlace(useDesignerStore.getState()),
  openDesign: () => {
    const state = useDesignerStore.getState();
    return {
      id: state.currentDesignId,
      name: state.designName,
      ...(state.itemKind === 'bin' ? { params: state.params } : {}),
    };
  },
};
