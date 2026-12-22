/**
 * Decides whether the export dialog should show its support ask. The gating is
 * the point: never on a user's FIRST export (they haven't printed the result
 * yet — too early to ask), from the 2nd export on, and at most once per cooldown
 * so frequent exporters are never nagged.
 *
 * Self-contained (its own localStorage key) so it stays out of the engagement
 * feature and both export paths can use it without a cross-feature import.
 */

import { claimKofiAsk } from '@/shared/support/kofiAsk';

const STORAGE_KEY = 'gridfinity-export-support-v1';
const COOLDOWN_DAYS = 30;
const MIN_EXPORTS_BEFORE_ASK = 2;

interface ExportSupportState {
  /** Lifetime count of successful exports across both tools. */
  exportCount: number;
  /** ISO timestamp the support ask was last shown. */
  lastShown?: string;
}

function load(): ExportSupportState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      // Validate the shape — a parseable-but-malformed payload (e.g. `{}` or a
      // non-numeric count) must not poison the counter with NaN and permanently
      // suppress the prompt.
      const parsed = JSON.parse(raw) as Partial<ExportSupportState>;
      return {
        exportCount: Number.isFinite(parsed.exportCount) ? (parsed.exportCount as number) : 0,
        lastShown: typeof parsed.lastShown === 'string' ? parsed.lastShown : undefined,
      };
    }
  } catch {
    /* ignore malformed / unavailable storage */
  }
  return { exportCount: 0 };
}

/** Export actions on this device since the counter began on 2026-06-06. */
export function readExportCount(): number {
  return load().exportCount;
}

function save(state: ExportSupportState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage may be full or unavailable */
  }
}

function cooledDown(lastShown: string | undefined): boolean {
  if (!lastShown) return true;
  const last = new Date(lastShown).getTime();
  if (Number.isNaN(last)) return true; // unparseable timestamp → treat as cooled down
  return Date.now() - last >= COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
}

/** Count a successful export. Call exactly once per successful export. */
export function recordExport(): void {
  const state = load();
  state.exportCount += 1;
  save(state);
}

/**
 * Whether to show the support ask now. Answering true stamps the cooldown, so
 * call it only at the moment the ask would be shown.
 */
export function claimSupportPrompt(): boolean {
  const state = load();
  // Last, so the week's ask is taken only when this ask shows.
  const show =
    state.exportCount >= MIN_EXPORTS_BEFORE_ASK && cooledDown(state.lastShown) && claimKofiAsk();
  if (show) {
    state.lastShown = new Date().toISOString();
    save(state);
  }
  return show;
}

/** Record a successful export and return whether to show the support ask now. */
export function recordExportAndShouldPromptSupport(): boolean {
  recordExport();
  return claimSupportPrompt();
}
