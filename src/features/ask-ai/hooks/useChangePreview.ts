import { useEffect } from 'react';
import { onSettingsWrite, useHalfGridModeStore, useSettingsStore } from '@/core/store';
import { setAppearancePreview } from '@/shared/hooks/appearancePreview';
import { CATALOG_KEYS, USER_SETTINGS_PATHS, catalogValues } from '@/shared/schema/settingsCatalog';
import { readSpaceMouseCatalog } from '@/shared/spacemouse/catalogSettings';
import type { Exchange, PreparedCall } from '@/agent/client/session';
import type { AskAiAdapter } from '../adapter';
import { useAskAiDecisions } from '../store/askAiDecisions';
import {
  endAppearancePreview,
  isAppearanceCall,
  showAppearancePreview,
  watchHalfUnitBins,
} from '../utils/appearanceCalls';
import { isBaseplateCall } from '../utils/baseplateCalls';
import { isDesignCall } from '../utils/designCalls';
import { isExportCall } from '../utils/exportCalls';
import { isReportCall } from '../utils/reportCalls';
import { isCopySettingsCall } from '../utils/copySettingsCalls';
import { isRenameCall } from '../utils/renameCalls';
import { isManageCall } from '../utils/manageCalls';
import { isDeleteCall } from '../utils/deleteCalls';
import type { AskAiMode } from '../utils/askAiMode';

const APPEARANCE_KEYS: ReadonlySet<string> = new Set(CATALOG_KEYS);

// Appearance settings belong to no tool, so their change shows in every one.
// An export or a copy shows nothing before its button opens the window.
type ChangeTool = AskAiMode | 'appearance' | 'rename' | 'items' | 'export' | 'report';

const toolOf = (call: PreparedCall): ChangeTool =>
  isAppearanceCall(call)
    ? 'appearance'
    : isRenameCall(call)
      ? 'rename'
      : isManageCall(call) || isDeleteCall(call)
        ? 'items'
        : isExportCall(call) || isCopySettingsCall(call)
          ? 'export'
          : isReportCall(call)
            ? 'report'
            : isDesignCall(call)
              ? 'designer'
              : isBaseplateCall(call)
                ? 'baseplate'
                : 'layout';

/** The change that waits for the reader in this tool, and that the tool can show. */
function waitingChange(
  exchanges: readonly Exchange[],
  mode: ChangeTool,
  decided: Readonly<Record<string, unknown>>
): PreparedCall | null {
  for (const exchange of exchanges) {
    const request = exchange.request;
    // Through Apply as well, so the tool shows the change until the applied one replaces it.
    // Not the layout: its ghosts follow the live layout, which holds the set from Apply on.
    const shows =
      request?.state === 'asking' || (request?.state === 'sending' && mode !== 'layout');
    if (request === null || !shows) continue;
    const call = request.calls.find(
      (candidate) =>
        candidate.kind === 'change' &&
        !candidate.unavailable &&
        candidate.settled === undefined &&
        toolOf(candidate) === mode &&
        !Object.hasOwn(decided, candidate.id)
    );
    if (call) return call;
  }
  return null;
}

/**
 * Shows the change that a card proposes in the tool on screen, for as long as
 * the card waits: Apply, Don't apply, Stop, New chat, a new question or a
 * switch of tool ends it, because each one ends the wait.
 */
export function useChangePreview(
  exchanges: readonly Exchange[],
  adapter: AskAiAdapter | null,
  mode: AskAiMode
): void {
  const decisions = useAskAiDecisions((s) => s.decisions);
  // Not applied, as Don't apply records it: the tool stops showing it at once.
  const declined = Object.fromEntries(
    Object.entries(decisions).filter(([, decision]) => decision.outcome === 'declined')
  );
  // In the designer an applied change ends too: the design preview holds it until its build
  // lands, and a remount while the result waits must not show the proposal again.
  const call = waitingChange(exchanges, mode, mode === 'designer' ? decisions : declined);
  useEffect(() => {
    if (call === null || adapter?.preview === undefined) return;
    adapter.preview(call);
    return () => adapter.clearPreview?.();
  }, [call, adapter]);
  const appearance = waitingChange(exchanges, 'appearance', declined);
  useEffect(() => {
    if (appearance === null) return;
    showAppearancePreview(appearance);
    // A hand edit ends the preview, so the reader sees what they picked. Apply ends it too.
    const stopMoves = useSettingsStore.subscribe((state, before) => {
      if (state.settings === before.settings) return;
      const spaceMouse = readSpaceMouseCatalog();
      const now = catalogValues(state.settings, spaceMouse);
      const was = catalogValues(before.settings, spaceMouse);
      if (USER_SETTINGS_PATHS.some((key) => now[key] !== was[key])) {
        endAppearancePreview(appearance);
      }
    });
    // A pick of the saved value moves nothing, but the reader still chose it.
    const stopPicks = onSettingsWrite((keys) => {
      if (keys.some((key) => APPEARANCE_KEYS.has(key))) endAppearancePreview(appearance);
    });
    // A new half-unit bin can refuse the card, and the card follows it, so the preview does too.
    const stopBins = watchHalfUnitBins(() => showAppearancePreview(appearance));
    // Half-grid mode is a setting of the card, so a hand switch of it ends the preview as above.
    const stopMode = useHalfGridModeStore.subscribe((state, before) => {
      if (state.halfGridMode !== before.halfGridMode) endAppearancePreview(appearance);
    });
    return () => {
      stopMoves();
      stopPicks();
      stopBins();
      stopMode();
      setAppearancePreview(null);
    };
  }, [appearance]);
}
