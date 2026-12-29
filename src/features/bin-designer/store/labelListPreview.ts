import { create } from 'zustand';
import type { LabelTextOverflow } from '@/shared/types/generation';
import type { BinParams } from '@/shared/types/bin';
import { withLabelListLine } from '@/shared/utils/labelList';

interface LabelListPreviewState {
  readonly line: readonly string[] | null;
  readonly reportEpoch: number | null;
  readonly reports: Readonly<Partial<Record<string, readonly LabelTextOverflow[]>>>;
}

export const INITIAL_LABEL_LIST_PREVIEW_STATE: LabelListPreviewState = {
  line: null,
  reportEpoch: null,
  reports: {},
};

export const useLabelListPreviewStore = create<LabelListPreviewState>()(
  () => INITIAL_LABEL_LIST_PREVIEW_STATE
);

export function labelListLineKey(line: readonly string[]): string {
  const texts = line.slice();
  while (texts.length > 0 && texts[texts.length - 1] === '') texts.pop();
  return JSON.stringify(texts);
}

export function setLabelListPreviewLine(line: readonly string[] | null): void {
  const current = useLabelListPreviewStore.getState().line;
  const same =
    current === line ||
    (current !== null && line !== null && labelListLineKey(current) === labelListLineKey(line));
  if (!same) useLabelListPreviewStore.setState({ line });
}

export function withPreviewLine(
  params: BinParams,
  line: readonly string[] | null,
  nozzleSizeMm: number
): BinParams {
  if (line === null || !params.label.enabled) return params;
  return withLabelListLine({ ...params, labelList: [line.slice()] }, 0, nozzleSizeMm);
}

export function recordLabelListReport(
  epoch: number,
  line: readonly string[],
  overflow: readonly LabelTextOverflow[]
): void {
  const state = useLabelListPreviewStore.getState();
  const reports = state.reportEpoch === epoch ? state.reports : {};
  useLabelListPreviewStore.setState({
    reportEpoch: epoch,
    reports: { ...reports, [labelListLineKey(line)]: overflow },
  });
}
