import { useTranslation } from '@/i18n';
import { usePreviewNotReady, type ExportNotReady } from '@/shared/components/ExportDialog';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { bedOverageValues } from '../utils/bedOverageValues';
import { updateBaseplateParams } from '../components/BaseplatePanel/panelState';
import type { BaseplateExportBlock } from './useBaseplateExport';

/** What the export window says while the plate gives no file. */
export function usePlateNotReady(block: BaseplateExportBlock | null): ExportNotReady | null {
  const t = useTranslation();
  const preview = usePreviewNotReady();
  const tiling = useBaseplatePageStore((s) => s.tiling);
  const reload = {
    label: t('pwaUpdate.reload'),
    primary: true,
    onClick: () => void reloadApp('baseplate_export', { dropWasmCache: true }),
  };

  switch (block) {
    case null:
      return null;
    case 'preview':
      return preview;
    case 'loading':
    case 'building':
      return 'waiting';
    case 'unsupported':
      return { message: t('baseplate.wasmUnsupported'), hint: t('baseplate.wasmUnsupportedHint') };
    case 'failed':
      return { message: t('baseplate.wasmLoadFailed'), actions: [reload] };
    case 'stopped':
      return { message: t('export.engineStopped'), actions: [reload] };
    case 'buildFailed':
      return { message: t('baseplate.generationFailed'), hint: t('baseplate.errorRetryHint') };
    case 'overBed':
      return {
        message: t('baseplate.splitOverBed', bedOverageValues(tiling?.bedOverages ?? [])),
        actions: tiling?.isCustomSplit
          ? [
              {
                label: t('baseplate.export.splitForBed'),
                primary: true,
                onClick: () => updateBaseplateParams({ splitOverride: undefined }),
              },
            ]
          : [],
      };
  }
}
