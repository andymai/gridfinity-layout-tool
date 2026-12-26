import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { CreateBinDesignsData } from '@/agent/contract';
import { binDesignsRefusal, refusedBinDesigns } from '@/agent/reader/binDesigns';
import type { BinDesignsPlan } from '@/agent/reader/binDesigns';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import type { TFunction } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import type { Mutations } from '@/shared/contexts';
import { getCollabMode } from '@/shared/hooks/useCollabMode';
import { loadBinDesignMaker } from '../adapter';
import { cardLayout, layoutOnCard, openLayout } from './cardLayout';
import type { LayoutOnCard } from './cardLayout';

export interface BinDesignsCallData extends BinDesignsPlan, LayoutOnCard {
  readonly tool: 'binDesigns';
  readonly key: string;
}

export const binDesignsData = (call: PreparedCall): BinDesignsCallData | null => {
  const data = call.data as { tool?: unknown } | null;
  return data?.tool === 'binDesigns' ? (call.data as BinDesignsCallData) : null;
};

export const isBinDesignsCall = (call: PreparedCall): boolean => binDesignsData(call) !== null;

const SHARED_ROOM = refusedBinDesigns(
  'The layout is open in a shared room. The other members would get the links of the bins but not the designs, so the app makes none there. The reader can do it on a copy of the layout outside the room.'
);

const NOT_SAVED = refusedBinDesigns(
  'The open layout is a shared one that the reader looks at and does not own, so nothing changed. The reader saves it to their library first and asks again.'
);

export async function prepareBinDesignsCall(
  call: BrowserCall,
  t: TFunction
): Promise<PreparedCall> {
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: t('layoutExport.createDesigns'),
    preview: null,
    data: null,
    unavailable: false,
  };
  const maker = await loadBinDesignMaker();
  const open = openLayout();
  if (maker === null || open === null) return { ...base, unavailable: true };
  if (getCollabMode().isCollaborative) return { ...base, settled: SHARED_ROOM };
  if (open.id === SHARED_PREVIEW_ID && open.plan !== true) return { ...base, settled: NOT_SAVED };
  const plan = maker.plan(open.layout);
  const refusal = binDesignsRefusal(plan, call.input);
  if (refusal !== null) return { ...base, settled: refusal };
  const data: BinDesignsCallData = {
    tool: 'binDesigns',
    ...layoutOnCard(call.input, open),
    ...plan,
  };
  return { ...base, data };
}

const UNREAD = refusedBinDesigns('The app could not read the open layout, so nothing changed.');
const OTHER_LAYOUT = refusedBinDesigns(
  'Nothing changed: the reader opened another layout before applying.'
);
const CHANGED = refusedBinDesigns(
  'The bins changed since the card showed these designs, so nothing changed. Propose it again.'
);
const UNSAVED = refusedBinDesigns(
  'The app could not save the designs on this device, so nothing changed.'
);

export async function applyBinDesignsCall(
  call: PreparedCall,
  mutations: Pick<Mutations, 'updateBin'>,
  t: TFunction,
  signal?: AbortSignal,
  onLinked?: () => void
): Promise<CreateBinDesignsData> {
  const data = binDesignsData(call);
  const maker = await loadBinDesignMaker();
  signal?.throwIfAborted();
  if (data === null || maker === null) return UNREAD;
  const open = cardLayout(data);
  if (open === null) return OTHER_LAYOUT;
  if (getCollabMode().isCollaborative) return SHARED_ROOM;
  const isCurrent = (): boolean => {
    const now = cardLayout(data);
    if (now === null || getCollabMode().isCollaborative) return false;
    const { key, left } = maker.plan(now.layout);
    return key === data.key && left === data.left;
  };
  if (!isCurrent()) return CHANGED;
  const made = await maker.create(
    mutations,
    (name) => t('designLinking.marginCopyName', { name }),
    { signal, isCurrent, onLinked }
  );
  if (made.kind === 'failed') return UNSAVED;
  if (made.kind === 'none') return CHANGED;
  const { designs: count, bins } = made;
  trackEvent('bin_designs_created', { source: 'ask_ai', designs: count, bins });
  return { outcome: 'applied', designs: count, bins, left: made.left };
}
