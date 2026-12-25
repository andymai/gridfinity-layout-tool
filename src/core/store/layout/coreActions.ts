import type {
  Layout,
  StoredBaseplateParams,
  LayoutId,
  GridUnits,
  Mm,
  BaseplateDesignId,
} from '@/core/types';
import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { clamp } from '@/shared/utils/math';
import type { EditSource, SetLocal, ImmerSet } from './types';

/** The layout as `importLayout` puts it in the store. */
export function asImported(layout: Layout): Layout {
  // A non-draft assigned into the draft is the caller's own object, and
  // Immer froze it if it was imported before, so migrate into a copy.
  return layout.baseplateParams
    ? { ...layout, baseplateParams: migrateBaseplateParams(layout.baseplateParams) }
    : layout;
}

export function createCoreActions(setLocal: SetLocal, set: ImmerSet) {
  return {
    importLayout: (newLayout: Layout, layoutId?: LayoutId, source: EditSource = 'local'): void => {
      set((state) => {
        state.layout = asImported(newLayout);
        state.activeLayoutId = layoutId ?? null;
        state.lastEditSource = source;
      });
    },

    setActiveLayoutId: (id: LayoutId | null): void => {
      set((state) => {
        state.activeLayoutId = id;
      });
    },

    setBaseplateParams: (params: StoredBaseplateParams): void => {
      setLocal((state) => {
        state.layout.baseplateParams = {
          ...params,
          paddingLeft: Math.max(0, params.paddingLeft) as Mm,
          paddingRight: Math.max(0, params.paddingRight) as Mm,
          paddingFront: Math.max(0, params.paddingFront) as Mm,
          paddingBack: Math.max(0, params.paddingBack) as Mm,
          magnetDiameter: clamp(params.magnetDiameter, 0.5, 20) as Mm,
          magnetDepth: clamp(params.magnetDepth, 0.5, 10) as Mm,
          ...(params.baseplateWidth !== undefined
            ? { baseplateWidth: clamp(params.baseplateWidth, 0.5, 50) as GridUnits }
            : {}),
          ...(params.baseplateDepth !== undefined
            ? { baseplateDepth: clamp(params.baseplateDepth, 0.5, 50) as GridUnits }
            : {}),
        };
      });
    },

    setActiveBaseplateLocal: (
      designId: BaseplateDesignId | null,
      params: StoredBaseplateParams
    ): void => {
      setLocal((state) => {
        state.layout.activeBaseplateId = designId;
        state.layout.baseplateParams = params;
        state.plateLoads += 1;
      });
    },

    restoreLayout: (layout: Layout): void => {
      set((state) => {
        state.layout = layout;
        state.lastEditSource = 'local';
      });
    },
  };
}
