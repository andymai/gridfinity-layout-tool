import { apiFetch } from '@/core/sync/apiFetch';
import { signInUrl } from '@/core/sync/session/sessionApi';
import type { AuthProvider } from '@/core/sync/session/sessionApi';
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

/** Goes to the payment page. False: it did not open, and the reader is still here. */
export async function openPayment(tool: AskAiMode, wanted: Wanted): Promise<boolean> {
  // First, because a new design gets its address with its first save.
  await saveEdits();
  try {
    const response = await apiFetch('/api/credits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, design: openDesign(tool) }),
    });
    const { url } = (await response.json()) as { url?: unknown };
    if (!response.ok || typeof url !== 'string') return false;
    markCreditsLeave({ to: 'payment', ...wanted });
    await saveEditsOrAsk();
    window.location.assign(url);
    return true;
  } catch {
    return false;
  }
}

export async function signInToBuy(provider: AuthProvider, wanted: Wanted): Promise<true> {
  await saveEditsOrAsk();
  saveToolReturnPath(window.location.pathname + window.location.search);
  markCreditsLeave({ to: 'signIn', ...wanted });
  window.location.assign(signInUrl(provider));
  return true;
}
