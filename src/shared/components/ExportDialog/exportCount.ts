const STORAGE_KEY = 'gridfinity-export-support-v1';

export interface ExportSupportState {
  /** Lifetime count of successful exports across both tools. */
  exportCount: number;
  /** ISO timestamp the support ask was last shown. */
  lastShown?: string;
}

export function loadExportState(): ExportSupportState {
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
  return loadExportState().exportCount;
}

export function saveExportState(state: ExportSupportState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage may be full or unavailable */
  }
}
