import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { engineIssue } from '@/shared/generation/engineIssue';
import type { EngineIssue } from '@/shared/generation/engineIssue';

export type ExportBlockReason = EngineIssue | 'preview' | 'buildFailed' | 'building';

export interface ExportBlock {
  readonly reason: ExportBlockReason;
  readonly text: string;
}

function firstReason(state: {
  readonly previewActive: boolean;
  readonly engine: EngineIssue | null;
  readonly buildFailed: boolean;
}): ExportBlockReason {
  if (state.previewActive) return 'preview';
  if (state.engine !== null && state.engine !== 'loading') return state.engine;
  if (state.buildFailed) return 'buildFailed';
  return state.engine ?? 'building';
}

function reasonText(reason: ExportBlockReason, t: TFunction): string {
  switch (reason) {
    case 'preview':
      return t('binDesigner.preview.applyOrDiscardFirst');
    case 'unsupported':
      return t('baseplate.wasmUnsupported');
    case 'failed':
      return t('baseplate.wasmLoadFailed');
    case 'stopped':
      return t('export.engineStopped');
    case 'buildFailed':
      return t('binDesigner.preview.generationFailed');
    case 'loading':
      return t('layoutExport.engineNotReady');
    case 'building':
      return t('export.stillBuilding');
  }
}

export function useExportBlock(exportIsOn: boolean, engineReady: boolean): ExportBlock | null {
  const t = useTranslation();
  const previewActive = useDesignPreviewActive();
  const wasmStatus = useDesignerStore((s) => s.wasmStatus);
  const buildFailed = useDesignerStore((s) => s.generation.status === 'error');
  if (exportIsOn) return null;
  const engine = engineIssue(wasmStatus, engineReady);
  const reason = firstReason({ previewActive, engine, buildFailed });
  return { reason, text: reasonText(reason, t) };
}
