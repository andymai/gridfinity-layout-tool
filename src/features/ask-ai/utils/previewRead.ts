import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { formatSeePreview, seePreviewInput } from '@/agent/contract/previewPicture';
import type { PreviewShot } from '@/agent/contract/previewPicture';
import type { OpenDesign } from '@/agent/reader/designs';
import type { TFunction } from '@/i18n';

/** see_preview: a picture of the designer's 3D preview, as the reader sees it, under read consent. */
export async function preparePreviewRead(
  call: BrowserCall,
  t: TFunction,
  openDesign: () => OpenDesign | null
): Promise<PreparedCall | null> {
  const input = seePreviewInput.safeParse(call.input);
  if (!input.success) return null;
  const take = openDesign()?.seePreview;
  const shot: PreviewShot =
    take === undefined ? { data: { outcome: 'noDesign' } } : await take(input.data.view);
  const { data } = shot;
  return {
    id: call.id,
    title:
      data.outcome === 'shown'
        ? t('askAi.read.previewPicture', { name: data.design })
        : t('askAi.read.noPreview'),
    preview: formatSeePreview(data, true),
    data,
    unavailable: false,
    ...(data.outcome === 'shown' && shot.picture !== undefined ? { picture: shot.picture } : {}),
  };
}
