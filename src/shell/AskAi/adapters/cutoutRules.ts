import type { CutoutRules } from '@/agent/reader/cutoutChanges';
import type { DesignRules } from '@/agent/changes/designChanges';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { photoOutline } from '@/features/ask-ai/utils/photoOutlineStore';
import { useDesignerStore } from '@/features/bin-designer';
import { raisedShapesLock } from '@/features/bin-designer/utils/controlLocks';
import { cutoutRules as editorRules } from '@/features/bin-designer/utils/cutoutRules';
import { getEnglishText, getStaticTranslation } from '@/i18n';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { generateLayoutId, generateUUID } from '@/shared/utils/uuid';

/** The cutout editor's steps, with the open design's grid mode, the layout's bed, the reader's nozzle and language. */
export function cutoutRules(design: DesignRules): CutoutRules {
  const editor = editorRules(design, {
    newId: generateUUID,
    newSetId: generateLayoutId,
    toolSetNames: (spec) => ({
      pocket: (size) =>
        getStaticTranslation(TOOL_FAMILIES[spec.family].text.pocket[spec.units], { size }),
      channel: getStaticTranslation('binDesigner.toolSets.fingerChannel'),
    }),
    printBed: () => {
      const { printBedSize, printBedDepth } = useLayoutStore.getState().layout;
      return { printBedSize, printBedDepth };
    },
    halfGridMode: () => useDesignerStore.getState().ui.halfGridMode,
    nozzleMm: () => useSettingsStore.getState().settings.printSettings.nozzleSizeMm,
    raisedLock: (params) => raisedShapesLock(params, getEnglishText) ?? null,
  });
  return { ...editor, tracedOutline: photoOutline };
}
