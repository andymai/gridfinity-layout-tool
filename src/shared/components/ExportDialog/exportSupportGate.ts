/**
 * Decides whether the export dialog should show its support ask. The gating is
 * the point: never on a user's FIRST export (they haven't printed the result
 * yet — too early to ask), from the 2nd export on, and at most once per cooldown
 * so frequent exporters are never nagged.
 */

import { claimKofiAsk } from '@/shared/support/kofiAsk';
import { loadExportState, saveExportState } from './exportCount';

const COOLDOWN_DAYS = 30;
const MIN_EXPORTS_BEFORE_ASK = 2;

function cooledDown(lastShown: string | undefined): boolean {
  if (!lastShown) return true;
  const last = new Date(lastShown).getTime();
  if (Number.isNaN(last)) return true; // unparseable timestamp → treat as cooled down
  return Date.now() - last >= COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
}

/** Count a successful export. Call exactly once per successful export. */
export function recordExport(): void {
  const state = loadExportState();
  state.exportCount += 1;
  saveExportState(state);
}

/**
 * Whether to show the support ask now. Answering true stamps the cooldown, so
 * call it only at the moment the ask would be shown.
 */
export function claimSupportPrompt(): boolean {
  const state = loadExportState();
  // Last, so the week's ask is taken only when this ask shows.
  const show =
    state.exportCount >= MIN_EXPORTS_BEFORE_ASK && cooledDown(state.lastShown) && claimKofiAsk();
  if (show) {
    state.lastShown = new Date().toISOString();
    saveExportState(state);
  }
  return show;
}

/** Record a successful export and return whether to show the support ask now. */
export function recordExportAndShouldPromptSupport(): boolean {
  recordExport();
  return claimSupportPrompt();
}
