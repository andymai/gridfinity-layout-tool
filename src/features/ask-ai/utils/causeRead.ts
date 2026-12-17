import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { findBuildCauseInput, formatFindBuildCause } from '@/agent/contract/buildCause';
import type { FindBuildCauseData } from '@/agent/contract/buildCause';
import type { OpenDesign } from '@/agent/reader/designs';
import type { TFunction } from '@/i18n';

/** find_build_cause: the bin designer's Find the cause search on the open design, as a read. */
export async function prepareCauseRead(
  call: BrowserCall,
  t: TFunction,
  openDesign: () => OpenDesign | null,
  signal: AbortSignal
): Promise<PreparedCall | null> {
  if (!findBuildCauseInput.safeParse(call.input).success) return null;
  const findCause = openDesign()?.findCause;
  const data: FindBuildCauseData =
    findCause === undefined ? { outcome: 'noDesign' } : await findCause(signal);
  return {
    id: call.id,
    title:
      data.outcome === 'noDesign'
        ? t('askAi.read.noDesign')
        : t('askAi.read.buildCause', { name: data.design }),
    // The panel shows exactly the text that the model would read.
    preview: formatFindBuildCause(data),
    data,
    unavailable: false,
  };
}
