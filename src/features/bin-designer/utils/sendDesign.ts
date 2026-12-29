import { isOk } from '@/core/result';
import { copyToClipboard } from '@/core/storage';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { TFunction } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { isMeshAssetRef } from '@/shared/generation/meshAsset';
import { designLinkUrl } from '@/shared/plan/designLink';
import { compactToolSets } from '@/shared/toolSets/linkedSets';

type SendOutcome = 'shared' | 'copied' | 'cancelled' | 'too_large' | 'imported_model' | 'failed';

async function send(): Promise<SendOutcome> {
  const { designName: name, params } = useDesignerStore.getState();
  if (Object.values(params.meshAssets ?? {}).some(isMeshAssetRef)) return 'imported_model';
  const compact = compactToolSets(params);
  const design =
    compact === null ? { name, params } : { name, params: compact.params, toolSets: compact.sets };
  const link = designLinkUrl(window.location.origin, design, undefined, 'phone');
  if (!isOk(link)) return 'too_large';
  if ('share' in navigator) {
    try {
      await navigator.share({ title: name, url: link.value });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyToClipboard(link.value)) ? 'copied' : 'failed';
}

export async function sendDesign(t: TFunction): Promise<void> {
  const outcome = await send();
  trackEvent('design_sent', { outcome });
  const { addToast } = useToastStore.getState();
  switch (outcome) {
    case 'copied':
      addToast(t('toast.linkCopied'), 'success');
      break;
    case 'too_large':
    case 'imported_model':
      addToast(t('binDesigner.sendToComputer.noLink'), 'error');
      break;
    case 'failed':
      addToast(t('binDesigner.sendToComputer.failed'), 'error');
      break;
    case 'shared':
    case 'cancelled':
      break;
  }
}
