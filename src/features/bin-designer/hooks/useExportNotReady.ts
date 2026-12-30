import { useTranslation } from '@/i18n';
import { useToastStore } from '@/core/store/toast';
import { usePreviewNotReady, type ExportNotReady } from '@/shared/components/ExportDialog';
import { engineIssue } from '@/shared/generation/engineIssue';
import { useEngineReady } from '@/shared/hooks/useEngineReady';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { useDesignerStore } from '../store/designer';
import { useDesignPreview } from '../store/designPreview';

/** What the export window says while the bin on screen gives no file. */
export function useExportNotReady(): ExportNotReady {
  const t = useTranslation();
  const preview = usePreviewNotReady();
  const previewOpen = useDesignPreview((session) => session?.phase === 'open');
  const engine = engineIssue(
    useDesignerStore((s) => s.wasmStatus),
    useEngineReady()
  );
  const failed = useDesignerStore(
    ({ generation: { status, mesh } }) => status === 'error' || (mesh?.error ?? null) !== null
  );
  const canUndo = useDesignerStore((s) => s.history.past.length > 0);

  if (previewOpen) return preview;
  const reload = {
    label: t('pwaUpdate.reload'),
    primary: true,
    onClick: () => void reloadApp('designer_export', { dropWasmCache: true }),
  };
  if (engine === 'unsupported') {
    return {
      message: t('binDesigner.preview.engineUnsupported'),
      hint: t('binDesigner.preview.engineUnsupportedHelpText'),
    };
  }
  if (engine === 'failed') {
    return {
      message: t('binDesigner.preview.engineLoadFailed'),
      hint: t('binDesigner.preview.engineLoadHelpText'),
      actions: [reload],
    };
  }
  if (engine === 'stopped') return { message: t('export.engineStopped'), actions: [reload] };
  if (!failed || engine === 'loading') return 'waiting';

  const { undo, setParams, params } = useDesignerStore.getState();
  return {
    message: t('binDesigner.export.buildFailed'),
    actions: [
      ...(canUndo
        ? [
            {
              label: t('binDesigner.revertToWorking'),
              primary: true,
              onClick: () => {
                undo();
                useToastStore.getState().addToast(t('binDesigner.revertedToWorking'), 'info', 3000);
              },
            },
          ]
        : []),
      { label: t('binDesigner.retry'), onClick: () => setParams({ ...params }) },
    ],
  };
}
