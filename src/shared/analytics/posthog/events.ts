/**
 * Public facade for PostHog event tracking.
 *
 * The 20+ tracking helpers are split across focused sibling modules; this
 * file re-exports the public surface and houses the small one-off
 * trackers (UTM capture, gallery open/close) that don't fit any of the
 * larger groupings.
 *
 * Sub-modules:
 *   - `eventsCore`         — layout/bin events + engagement milestones
 *   - `eventsPerson`       — person properties + feature-adoption flags
 *   - `eventsErrors`       — exception capture + failure tracking
 *   - `pwaEvents`          — install availability, installs, display mode
 *   - `binExportEvents`    — sibling file (kept for line-cap headroom)
 */

import type { AskAiWay } from '@/shared/askAi/askAiEntry';
import { isFirstSession } from './identity';
import { UTM_KEYS, readCampaignParams } from './campaignParams';
import { getPosthogInstance } from './init';
import { queueOnceProperties } from './eventsPerson';
import { trackEvent, getDeviceType } from './trackEvent';

// Re-export so callers using the barrel keep working
export { getDeviceType, trackEvent };
export {
  trackLayoutSnapshot,
  trackLayoutAction,
  trackFillOperation,
  trackPaintMode,
  trackBinCreated,
  trackDrawerShapeEditorOpened,
  trackDrawerShapeApplied,
  trackDrawerShapeReset,
  trackDrawerMeasuredCommitted,
  trackDrawerHalfFitSuggestion,
  trackDrawerMeasurementCleared,
  trackDrawerSizePrompt,
  MILESTONE_THRESHOLDS,
  trackDesignCreated,
  type AnalyticsTrigger,
  type BinCreatedProperties,
  type DrawerMeasuredCommittedProperties,
  type DrawerShapeAppliedProperties,
  type DrawerShapeEditor,
} from './eventsCore';
export {
  attachPersonProperties,
  computeEngagementTier,
  updatePersonProperties,
  markFeatureUsed,
} from './eventsPerson';
export {
  captureException,
  getLayoutContext,
  trackLayoutSaveFailure,
  trackTemplateLoadError,
} from './eventsErrors';
export {
  listenForDisplayModeChanges,
  listenForPwaInstall,
  listenForPwaInstallAvailability,
  noteCurrentDisplayMode,
  trackPwaInstallOfferClosed,
  trackPwaInstallPromptResult,
  trackPwaInstallPromptShown,
  type PwaInstallPlacement,
} from './pwaEvents';
export { trackExportOpened } from '@/shared/analytics/posthog/conversionEvents';

// UTM PARAMETER TRACKING

/**
 * Set the UTM parameters of the landing address as once-only person properties
 * in PostHog (first-touch attribution), and take them off the address if they
 * are still on it.
 */
export function captureUtmParameters(campaign = readCampaignParams()): void {
  try {
    const params: Record<string, string> = {};
    for (const key of UTM_KEYS) {
      const value = campaign.get(key);
      if (value) params[key] = value;
    }

    if (Object.keys(params).length === 0) return;

    if (!getPosthogInstance()) return;

    // The event carries the once-only person properties.
    queueOnceProperties(params);
    trackEvent('utm_captured', params);

    // Clean UTM params from URL to avoid double-counting on refresh
    const url = new URL(window.location.href);
    if (!UTM_KEYS.some((key) => url.searchParams.has(key))) return;
    for (const key of UTM_KEYS) {
      url.searchParams.delete(key);
    }
    // window.history.state is typed as `any` by the DOM lib; widen to `unknown`.
    const currentState: unknown = window.history.state ?? null;
    window.history.replaceState(currentState, '', url.toString());
  } catch {
    // Fail silently
  }
}

// GALLERY TRACKING

/**
 * Track gallery opened with first-session context.
 */
export function trackGalleryOpened(layoutCount: number): void {
  trackEvent('gallery_opened', {
    layout_count: layoutCount,
    is_first_session: isFirstSession(),
  });
}

/**
 * Track gallery close with reason indicating user behavior.
 */
export function trackGalleryClosed(reason: 'applied_template' | 'dismissed'): void {
  trackEvent('gallery_closed', { reason });
}

// ASK AI TRACKING

const ASK_AI_OPENED_KEY = 'gridfinity-ask-ai-opened';

export function trackAskAiOpened(
  way: AskAiWay,
  tool: 'layout' | 'designer' | 'baseplate'
): boolean {
  try {
    if (sessionStorage.getItem(ASK_AI_OPENED_KEY) !== null) return false;
    sessionStorage.setItem(ASK_AI_OPENED_KEY, '1');
  } catch {
    // With no session store there is no limit of one, so nothing goes out.
    return false;
  }
  trackEvent('ask_ai_opened', { way, tool });
  return true;
}

export interface AskAiClosedUnasked {
  readonly way: AskAiWay;
  readonly tool: 'layout' | 'designer' | 'baseplate';
  readonly seconds: number;
  readonly end: 'closed' | 'left';
  readonly state: 'loading' | 'permission' | 'resting' | 'draft' | 'start';
}

export function trackAskAiClosedUnasked(closed: AskAiClosedUnasked): void {
  trackEvent('ask_ai_closed_unasked', { ...closed });
}

/** The panel lost the summary and turns that the server could not verify, and the chat starts again. */
export function trackAskAiHistoryDropped(dropped: number): void {
  trackEvent('ask_ai_history_dropped', { dropped });
}

/** A /check that found nothing, which the app answered with no model call. */
export function trackAskAiCheckClean(
  tool: 'layout' | 'designer' | 'baseplate',
  from: string
): void {
  trackEvent('ask_ai_check_clean', { tool, from });
}

/** A page of the docs that a new chat offered, which the reader opened in place of a question. */
export function trackAskAiDocsOpened(
  link: string,
  tool: 'layout' | 'designer' | 'baseplate'
): void {
  trackEvent('ask_ai_docs_opened', { link, tool });
}

export type AskAiChangeReason = 'mixed' | 'several' | 'app_error' | 'rejected' | 'stale';

/**
 * What became of a change that Ask AI proposed. `shown` counts each card, so a
 * card that the reader left unanswered still counts. `reason` goes with `refused` only.
 * It must never carry the trace or chat id: this client knows the person, and the
 * traces hold the text of a chat that no person is tied to.
 */
export function trackAskAiChange(change: {
  readonly tool: string;
  readonly outcome:
    | 'shown'
    | 'applied'
    | 'declined'
    | 'refused'
    | 'unavailable'
    | 'outdated'
    | 'failed'
    | 'undone';
  readonly reason: AskAiChangeReason | null;
  /** The reader sent a new question while the card waited, then reviewed it again. */
  readonly again?: true;
  /** How the chat got its first level, and the level that proposed the change. Absent without levels. */
  readonly started?: 'quick' | 'standard' | 'picked';
  readonly level?: 'quick' | 'standard' | 'deep';
}): void {
  trackEvent('ask_ai_change', { ...change });
}

/** The reader saw the pack of credits and its price. */
export function trackAskAiCreditsOffer(shown: {
  readonly tool: 'layout' | 'designer' | 'baseplate';
  readonly from: 'menu' | 'rest';
  readonly signed_in: boolean;
}): void {
  trackEvent('ask_ai_credits_offer', { ...shown });
}

export interface AskAiLimit {
  readonly stage: 'countdown' | 'usedUp';
  readonly level: 'quick' | 'standard';
  /** For Standard `usedUp`: what ran out, the questions of the reader, of their network or of all readers. */
  readonly reason?: 'own' | 'network' | 'shared';
}

/** The panel told the reader how many free questions are left, or that they are used up. */
export function trackAskAiLimit(limit: AskAiLimit): void {
  trackEvent('ask_ai_limit', { ...limit });
}

export type AskAiAfterLimit = 'quick' | 'quickForFree' | 'credit' | 'getCredits' | 'supporter';

/** What the reader did first after the free questions on Standard were used up. */
export function trackAskAiAfterLimit(next: AskAiAfterLimit): void {
  trackEvent('ask_ai_after_limit', { next });
}

/** The reader pressed Buy, or a sign-in button in its place. The server counts each payment that ends. */
export function trackAskAiBuyCredits(press: {
  readonly tool: 'layout' | 'designer' | 'baseplate';
  readonly from: 'menu' | 'rest';
  readonly signed_in: boolean;
}): void {
  trackEvent('ask_ai_buy_credits', { ...press });
}

/** What the maker wanted when the Supporter sheet opened. */
export type SupporterSheetFrom = 'trace' | 'question' | 'deep' | 'account';

type SupporterProduct = 'pass7' | 'pass30' | 'pass90';

/** The maker saw what a Supporter gets, and what it costs. */
export function trackSupporterSheet(shown: {
  readonly from: SupporterSheetFrom;
  readonly signed_in: boolean;
}): void {
  trackEvent('supporter_sheet', { ...shown });
}

/** The maker picked another choice than the one that was marked. */
export function trackSupporterChoice(picked: { readonly product: SupporterProduct }): void {
  trackEvent('supporter_choice', { ...picked });
}

export function trackSupporterCheckout(press: { readonly product: SupporterProduct }): void {
  trackEvent('supporter_checkout', { ...press });
}

/** The time of a payment from this browser arrived. The server counts each payment that ends. */
export function trackSupporterPaid(paid: { readonly product: SupporterProduct }): void {
  trackEvent('supporter_paid', { ...paid });
}

/** `page`: Cancel on the payment page. `return`: the maker came back with no payment. */
export function trackSupporterCancelled(cancelled: {
  readonly product: SupporterProduct;
  readonly how: 'page' | 'button' | 'return';
}): void {
  trackEvent('supporter_cancelled', { ...cancelled });
}

// HELP MODAL TRACKING

/**
 * Sanitize a help search query before sending to telemetry: lowercase + truncated
 * to 80 chars so PII-shaped strings (an email, a long phrase, etc.) can't slip
 * through verbatim. Not a privacy guarantee, but a sensible limit.
 */
function sanitizeQuery(query: string): string {
  return query.trim().toLowerCase().slice(0, 80);
}

export function trackHelpSearchJump(entryId: string, query: string, position: number): void {
  trackEvent('help_search_jump', {
    entry_id: entryId,
    query: sanitizeQuery(query),
    position,
  });
}

export function trackHelpSearchEmpty(query: string, mode?: string): void {
  trackEvent('help_search_empty', {
    query: sanitizeQuery(query),
    ...(mode ? { mode } : {}),
  });
}

export function trackHelpCommandPaletteFallthrough(query: string, mode?: string): void {
  trackEvent('help_command_palette_fallthrough', {
    query: sanitizeQuery(query),
    ...(mode ? { mode } : {}),
  });
}
