/**
 * Campaign tags of the landing address. posthog-js reads them from
 * `document.URL` and has no option to pass them in, but it loads late: by then
 * the planner has replaced the address with `/l/<id>/<slug>`. Like linkHash.ts,
 * this module imports nothing, so that init.ts stays out of import cycles.
 */

export const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
] as const;
const CLICK_ID_KEYS = ['rdt_cid', 'gclid', 'fbclid', 'msclkid'] as const;

/** Only the listed keys: any other part of an address can hold what a visitor typed. */
export function readCampaignParams(): URLSearchParams {
  const search = new URLSearchParams(window.location.search);
  const campaign = new URLSearchParams();
  for (const key of [...UTM_KEYS, ...CLICK_ID_KEYS]) {
    const value = search.get(key);
    if (value) campaign.set(key, value);
  }
  return campaign;
}

function replaceAddress(url: string): void {
  try {
    window.history.replaceState(window.history.state, '', url);
  } catch {
    // Safari refuses after 100 changes in 30 seconds. The tags are lost then, not the start.
  }
}

/**
 * Puts lost tags back in the address bar and returns the call that restores the
 * address, once. Restore it in the same tick, before anything else reads it.
 */
export function showCampaignParams(campaign: URLSearchParams): () => void {
  const { href, pathname, search } = window.location;
  const current = new URLSearchParams(search);
  let isShown = [...campaign].some(([key, value]) => current.get(key) !== value);
  if (isShown) replaceAddress(`${pathname}?${campaign.toString()}`);
  return () => {
    if (!isShown) return;
    isShown = false;
    replaceAddress(href);
  };
}
