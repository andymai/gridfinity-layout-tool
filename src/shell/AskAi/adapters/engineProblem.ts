import type { OpenExportData } from '@/agent/contract/openExport';
import { bridgeManager } from '@/shared/generation/bridge';
import { engineIssue } from '@/shared/generation/engineIssue';
import type { EngineIssue, WasmStatus } from '@/shared/generation/engineIssue';

const UNSUPPORTED = 'This browser cannot run the 3D engine.';
const FAILED = 'The 3D engine failed to load.';

export const ENGINE_FAILURES: Partial<Record<WasmStatus, string>> = {
  unsupported: UNSUPPORTED,
  error: FAILED,
};

const RELOAD = 'Tell the reader to reload the page, then ask for the export again.';

const EXPORT_PROBLEMS: Record<Exclude<EngineIssue, 'loading'>, string> = {
  unsupported: `${UNSUPPORTED} Tell the reader that a reload does not help, and that another browser does.`,
  failed: `${FAILED} ${RELOAD}`,
  stopped: `The 3D engine stopped. ${RELOAD}`,
};

const PAGE_KINDS: Record<'baseplate' | 'designer', ReadonlySet<unknown>> = {
  baseplate: new Set(['baseplate']),
  designer: new Set(['design', 'labelPlates']),
};

export function engineRefusal(
  page: keyof typeof PAGE_KINDS,
  input: unknown,
  wasmStatus: WasmStatus
): OpenExportData | null {
  if (!PAGE_KINDS[page].has((input as { kind?: unknown } | null)?.kind)) return null;
  const issue = engineIssue(wasmStatus, bridgeManager.engineReady);
  if (issue === null || issue === 'loading') return null;
  return { outcome: 'refused', reason: `Nothing opened: ${EXPORT_PROBLEMS[issue]}` };
}
