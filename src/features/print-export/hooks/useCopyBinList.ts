import { useEffect, useState } from 'react';
import { copyToClipboard, exportPrintListTSV } from '@/core/storage';
import { useToastStore } from '@/core/store/toast';
import { effectiveGridUnitMmY } from '@/core/types';
import type { EnhancedPrintRow, Layout } from '@/core/types';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';

const FEEDBACK_MS = 2000;

type CopyLayout = Pick<Layout, 'gridUnitMm' | 'gridUnitMmY' | 'categories'>;

export interface UseCopyBinListReturn {
  /** True for two seconds after a copy. */
  copied: boolean;
  copyBinList: (rows: EnhancedPrintRow[], layout: CopyLayout) => Promise<void>;
}

/** Call it in a component that stays mounted: `copied` is lost with its owner. */
export function useCopyBinList(): UseCopyBinListReturn {
  const t = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyBinList = async (rows: EnhancedPrintRow[], layout: CopyLayout): Promise<void> => {
    const tsv = exportPrintListTSV(rows, {
      gridUnitMm: layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(layout),
      categories: layout.categories,
    });
    if (!(await copyToClipboard(tsv))) {
      useToastStore.getState().addToast(t('toast.listCopyFailed'), 'error');
      return;
    }
    setCopied(true);
    trackEvent('ui.layoutExported', { format: 'tsv' });
  };

  return { copied, copyBinList };
}
