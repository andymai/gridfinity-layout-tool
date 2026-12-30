import { apiFetch } from '@/core/sync/apiFetch';
import { signInUrl } from '@/core/sync/session/sessionApi';
import type { AuthProvider } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import { watchLeaveCancel } from '@/shared/pwa/pageLeave';
import { saveEdits, saveEditsOrAsk } from '@/shared/pwa/saveBeforeReload';
import { saveToolReturnPath } from '@/shared/utils/communityReturnPath';
import { markCreditsLeave } from '../store/creditsReturn';
import type { CreditsLeave } from '../store/creditsReturn';
import type { AskAiMode } from './askAiMode';

/** One pack, as the offer names it. The server and the price in Stripe decide what a buyer gets and pays. */
export const PACK = { credits: 25, usd: 5 } as const;

type Wanted = Pick<CreditsLeave, 'had' | 'deep'>;

function openDesign(tool: AskAiMode): string | undefined {
  const id = tool === 'designer' ? new URLSearchParams(window.location.search).get('id') : null;
  return id !== null && /^[\w-]{1,64}$/.test(id) ? id : undefined;
}

/** `here`: the reader is still on this page, and nothing failed. */
export type LeaveEnd = 'left' | 'here' | 'failed';

// The browser asks at the start of a departure, before it loads the other page.
const PROMPT_WAIT_MS = 1000;

async function leaveFor(url: string, leave: CreditsLeave): Promise<LeaveEnd> {
  await saveEditsOrAsk();
  markCreditsLeave(leave);
  const watch = watchLeaveCancel();
  window.location.assign(url);
  const end = await Promise.race([
    watch.cancelled.then(() => 'here' as const),
    new Promise<'left'>((resolve) => setTimeout(() => resolve('left'), PROMPT_WAIT_MS)),
  ]);
  watch.stop();
  if (end === 'here') markCreditsLeave(null);
  return end;
}

export async function openPayment(tool: AskAiMode, wanted: Wanted): Promise<LeaveEnd> {
  // First, because a new design gets its address with its first save.
  await saveEdits();
  try {
    const response = await apiFetch('/api/credits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, design: openDesign(tool) }),
    });
    // The offer asks for a sign-in then, because the 401 signed the reader out here too.
    if (response.status === 401 && useSessionStore.getState().status === 'anonymous') return 'here';
    const { url } = (await response.json()) as { url?: unknown };
    if (!response.ok || typeof url !== 'string') return 'failed';
    return await leaveFor(url, { to: 'payment', ...wanted });
  } catch {
    return 'failed';
  }
}

export async function signInToBuy(provider: AuthProvider, wanted: Wanted): Promise<LeaveEnd> {
  // First, because a new design gets its address with its first save.
  await saveEdits();
  saveToolReturnPath(window.location.pathname + window.location.search);
  return leaveFor(signInUrl(provider), { to: 'signIn', ...wanted });
}
