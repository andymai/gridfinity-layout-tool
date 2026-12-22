import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { PlannedCopy } from '@/agent/reader/openCopySettings';
import type { TFunction } from '@/i18n';

export interface CopySettingsCallData {
  readonly tool: 'copySettings';
  /** The model's own input, which the button prepares again on the designs as they are then. */
  readonly input: unknown;
  readonly copy: PlannedCopy | null;
  /** Every unsaved design has one id, so the editor session pins an unsaved source; null for a saved one. */
  readonly session: number | null;
  /** The translation key of each ticked setting, in the order of `copy.settings`. */
  readonly labels: readonly string[];
}

export const isCopySettingsCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'copySettings';

export const copySettingsDataOf = (call: PreparedCall): CopySettingsCallData | null =>
  isCopySettingsCall(call) ? (call.data as CopySettingsCallData) : null;

export function copySettingsUnavailable(call: BrowserCall): PreparedCall {
  const data: CopySettingsCallData = {
    tool: 'copySettings',
    input: call.input,
    copy: null,
    session: null,
    labels: [],
  };
  return { id: call.id, kind: 'change', title: '', preview: null, data, unavailable: true };
}

export function copySettingsTitle(call: PreparedCall, t: TFunction): string {
  const copy = copySettingsDataOf(call)?.copy;
  return copy === undefined || copy === null
    ? t('binDesigner.settingsSync.title')
    : t('askAi.copySettings.title', { name: copy.name });
}
