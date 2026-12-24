import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenExportData } from '@/agent/contract/openExport';
import { openedExport, prepareLayoutExport } from '@/agent/reader/openExport';
import type { LayoutExportFacts } from '@/agent/reader/openExport';
import { BREAKPOINTS, isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useViewStore } from '@/core/store/view';
import { exportDataOf } from '@/features/ask-ai/utils/exportCalls';
import type { ExportCallData } from '@/features/ask-ai/utils/exportCalls';
import { getLinkedBins } from '@/features/design-linking';

const OTHER_LAYOUT =
  'Nothing opened: the reader opened another layout before pressing the button. Call open_export again for the layout that is open now.';
const CHANGED =
  'Nothing opened: the bins of the layout changed after the card showed, so the export window would differ from the card. Call open_export again.';

/** What the layout export window counts, as it counts the bins of the open layout. */
export function layoutExportFacts(): LayoutExportFacts | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  if (!isRealLayoutId(activeLayoutId)) return null;
  const bins = getLinkedBins(layout.bins).length;
  return {
    name: layout.name.slice(0, 100),
    // The phone shell has no header, which holds the window (`useResponsive`).
    windowShown: window.innerWidth >= BREAKPOINTS.MD,
    bins,
    skipped: layout.bins.length - bins,
  };
}

export function prepareLayoutExportCall(call: BrowserCall): PreparedCall {
  const prepared = prepareLayoutExport(layoutExportFacts(), call.input);
  if (prepared.kind === 'refused') {
    return {
      id: call.id,
      kind: 'change',
      title: '',
      preview: null,
      data: null,
      unavailable: false,
      settled: prepared.data,
    };
  }
  const data: ExportCallData = {
    tool: 'export',
    input: call.input,
    designId: null,
    session: null,
    layoutId: useLayoutStore.getState().activeLayoutId ?? undefined,
    export: prepared.export,
  };
  return { id: call.id, kind: 'change', title: '', preview: null, data, unavailable: false };
}

/** Opens the layout export window with the card's format, after the export prepares again on the live layout. */
export function applyLayoutExportCall(call: PreparedCall, signal?: AbortSignal): OpenExportData {
  // From here to the window's setters nothing waits, so a Stop before this line opens nothing.
  signal?.throwIfAborted();
  const data = exportDataOf(call);
  if (
    data === null ||
    data.export === null ||
    data.layoutId === undefined ||
    useLayoutStore.getState().activeLayoutId !== data.layoutId
  ) {
    return { outcome: 'refused', reason: OTHER_LAYOUT };
  }
  const prepared = prepareLayoutExport(layoutExportFacts(), data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const planned = prepared.export;
  if (JSON.stringify(planned) !== JSON.stringify(data.export)) {
    return { outcome: 'refused', reason: CHANGED };
  }
  useViewStore.getState().setLayoutExportOpen(true, planned.format);
  return openedExport(planned);
}
