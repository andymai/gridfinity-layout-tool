import { useDesignerStore } from '@/features/bin-designer/store';
import { getFeatureStatus, resolveConstraints } from '@/shared/constraints';
import type { BinParams, ScanInteriorSwitch, ScanSource } from '@/features/bin-designer/types';

/** The params a scan runs on: the bin as Custom Cutouts, switched if it isn't already. */
function asCustomCutouts(params: BinParams): BinParams {
  if (params.style === 'solid' && params.base.solid) return params;
  return resolveConstraints(params, { feature: 'style.solid', enabled: true }).params;
}

/** Whether a scan can add cutouts to this bin once it is Custom Cutouts. */
export function canStartScan(params: BinParams): boolean {
  return getFeatureStatus(asCustomCutouts(params), 'cutouts').available;
}

let lastAnswer: { readonly params: BinParams; readonly canStart: boolean } | null = null;

/**
 * `canStartScan` as a store selector: the constraint check reruns only when the
 * params object changes, and a component re-renders only when the answer does.
 */
export function selectCanStartScan(state: { readonly params: BinParams }): boolean {
  if (lastAnswer?.params !== state.params) {
    lastAnswer = { params: state.params, canStart: canStartScan(state.params) };
  }
  return lastAnswer.canStart;
}

function switchToCustomCutouts(): ScanInteriorSwitch | null {
  const before = useDesignerStore.getState();
  const { params: paramsBefore, ui, history } = before;
  const next = asCustomCutouts(paramsBefore);
  if (next !== paramsBefore) before.setParams(next);
  before.setInteriorCard('solid');
  const { params: paramsAfter } = useDesignerStore.getState();
  if (paramsAfter === paramsBefore) return ui.scanInteriorSwitch;
  return { paramsBefore, paramsAfter, cardBefore: ui.interiorCard, pastBefore: history.past };
}

/**
 * Open scanning on the bin, switching the interior to Custom Cutouts first the
 * way its card does (one undo step). On desktop that is the cut editor with the
 * "Scan a tool" dialog up, where `growBin` makes each scan grow the bin to fit.
 * Below desktop, where the editor doesn't render, it is the phone scan flow.
 */
export function startScan(source: ScanSource, { growBin = false, phone = false } = {}): void {
  const { openScanDialog, openPhoneScan, setScanInteriorSwitch } = useDesignerStore.getState();
  const interiorSwitch = switchToCustomCutouts();
  setScanInteriorSwitch(growBin ? null : interiorSwitch);
  if (phone) openPhoneScan(source);
  else openScanDialog(source, growBin);
}

/**
 * Open the tool set dialog on the bin, switching the interior to Custom
 * Cutouts first as {@link startScan} does. Desktop only: the dialog lives in
 * the cut editor, which doesn't render below desktop.
 */
export function startToolSet(): void {
  const { openToolSetDialog, setScanInteriorSwitch } = useDesignerStore.getState();
  setScanInteriorSwitch(switchToCustomCutouts());
  openToolSetDialog(null);
}

export function returnInterior(): void {
  const { ui, params, history, undo, setCutoutEditorOpen } = useDesignerStore.getState();
  const { scanInteriorSwitch, halfGridMode, shapeEditorOpen } = ui;
  if (scanInteriorSwitch === null || params !== scanInteriorSwitch.paramsAfter) return;
  if (history.past.at(-1)?.params !== scanInteriorSwitch.paramsBefore) return;
  undo();
  setCutoutEditorOpen(false);
  useDesignerStore.setState((state) => {
    state.history.past = [...scanInteriorSwitch.pastBefore];
    state.ui.interiorCard = scanInteriorSwitch.cardBefore;
    state.ui.halfGridMode = halfGridMode;
    state.ui.shapeEditorOpen = shapeEditorOpen;
  });
}
