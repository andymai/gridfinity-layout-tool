/**
 * Web Worker entry point for bin geometry generation using brepjs (OpenCascade WASM).
 *
 * Receives messages from GenerationBridge, initializes the OCCT kernel,
 * and dispatches to focused handler modules.
 *
 * Protocol:
 * - INIT -> (load WASM) -> INIT_READY
 * - GENERATE -> PROGRESS* -> MESH_RESULT | ERROR
 * - EXPORT -> EXPORT_RESULT | ERROR (uses cached solid or regenerates)
 * - CANCEL -> (silently skips a preview whose build has not started)
 * - PUT_MESH / DROP_MESH -> (keep or release a mesh file the next requests' refs name)
 */

// Must be first import — polyfills Symbol.dispose before brepjs loads
import './symbolDisposePolyfill';

import type { WorkerMessage } from '../bridge/types';
import type { KernelName } from '../bridge/types';
import { mapBinParams } from '../bridge/binParamsMessages';
import type { InitStep } from '@/shared/generation/workerStartError';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';
import type { WasmLoadResult } from './wasmInstantiator';
import { loadBrepkit, loadManifold, loadOcctWasm, setLateFontHandler } from './wasmInstantiator';
import { estimateBinGeneration } from './generators/estimateBin';
import { clearAllCaches } from './generators/shapeCache';
import {
  respond,
  formatError,
  setKernelInitialized,
  getKernelInfo,
  cancelRequest,
} from './handlers/workerContext';
import {
  handleGenerate,
  handleWarm,
  giveUpWaitingWarm,
  handleGenerateBaseplate,
  handleGenerateBaseplateMargin,
} from './handlers/generateHandler';
import { handleGenerateItem, handleExportItem } from './handlers/generateItemHandler';
import './items/registerGenerators';
import {
  handleExport,
  handleExportBaseplate,
  handleExportBaseplateMargin,
  handleExportConnectorKey,
  handleExportConnectorSample,
  handleExportLabelPlates,
  handleExportLabelFitSample,
  handleExportSlideFitSample,
  handleExportDividerFitSample,
  handleExportFitTest,
  handleExportDividers,
  handleExportCombined,
} from './handlers/exportHandler';
import {
  handleSplitPreview,
  handleSplitPreviewRange,
  handleSplitExport,
  handleSplitExportRange,
} from './handlers/splitHandler';
import { handleImportMesh } from './handlers/importMeshHandler';
import { beginMeshRequest, dropMeshFile, receiveMeshFile } from './meshFiles';

/** Initialize the geometry kernel selected by the INIT message. */
async function initKernel(kernel: KernelName = 'occt-wasm', reloadEngine = false): Promise<void> {
  const reportStep = (step: InitStep): void => respond({ type: 'INIT_PROGRESS', step });
  // A shape built without its font lacks the text, and no cache key says so.
  setLateFontHandler(clearAllCaches);
  let result: WasmLoadResult;
  switch (kernel) {
    case 'brepkit':
      result = await loadBrepkit();
      break;
    case 'manifold':
      result = await loadManifold();
      break;
    case 'occt-wasm':
      result = await loadOcctWasm(() => reportStep('download'), {
        onStep: reportStep,
        reload: reloadEngine,
      });
      break;
  }
  setKernelInitialized(kernel, result.isThreaded, result.hardwareConcurrency);
}

self.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
  // A layout can change the base a stored design stands on, and with it the
  // wall height a draft's flare is derived from.
  const message = mapBinParams(event.data, withSyncedWallDraft);
  if (message.type === 'PUT_MESH') {
    receiveMeshFile(message.hash, message.bytes);
    return;
  }
  if (message.type === 'DROP_MESH') {
    dropMeshFile(message.hash);
    return;
  }

  giveUpWaitingWarm();
  const endMeshRequest = beginMeshRequest();
  void (async () => {
    switch (message.type) {
      case 'INIT':
        // The next worker waits until this one has loaded (`workerTurn`).
        respond({ type: 'INIT_PROGRESS', step: 'loaded' });
        try {
          await initKernel(message.kernel, message.reloadEngine);
          const info = getKernelInfo();
          respond({
            type: 'INIT_READY',
            isThreaded: info.isThreaded,
            hardwareConcurrency: info.hardwareConcurrency,
            kernel: info.kernel,
          });
        } catch (e) {
          respond({
            type: 'ERROR',
            requestId: '__init__',
            error: `Kernel init failed: ${formatError(e)}`,
          });
        }
        break;

      case 'GENERATE':
        await handleGenerate(message);
        break;

      case 'WARM':
        await handleWarm(message);
        break;

      case 'ESTIMATE':
        respond({
          type: 'ESTIMATE_RESULT',
          requestId: message.payload.requestId,
          predictedMs: estimateBinGeneration(message.payload.params),
        });
        break;

      case 'GENERATE_BASEPLATE':
        await handleGenerateBaseplate(message);
        break;

      case 'GENERATE_BASEPLATE_MARGIN':
        await handleGenerateBaseplateMargin(message);
        break;

      case 'GENERATE_ITEM':
        await handleGenerateItem(message);
        break;

      case 'EXPORT_ITEM':
        await handleExportItem(message);
        break;

      case 'GENERATE_SPLIT_PREVIEW':
        await handleSplitPreview(message);
        break;

      case 'GENERATE_SPLIT_PREVIEW_RANGE':
        await handleSplitPreviewRange(message);
        break;

      case 'EXPORT':
        await handleExport(message);
        break;

      case 'EXPORT_BASEPLATE':
        await handleExportBaseplate(message);
        break;

      case 'EXPORT_BASEPLATE_MARGIN':
        await handleExportBaseplateMargin(message);
        break;

      case 'EXPORT_CONNECTOR_KEY':
        await handleExportConnectorKey(message);
        break;

      case 'EXPORT_CONNECTOR_SAMPLE':
        await handleExportConnectorSample(message);
        break;

      case 'EXPORT_LABEL_PLATES':
        await handleExportLabelPlates(message);
        break;

      case 'EXPORT_LABEL_FIT_SAMPLE':
        await handleExportLabelFitSample(message);
        break;

      case 'EXPORT_SLIDE_FIT_SAMPLE':
        await handleExportSlideFitSample(message);
        break;

      case 'EXPORT_DIVIDER_FIT_SAMPLE':
        await handleExportDividerFitSample(message);
        break;

      case 'EXPORT_FIT_TEST':
        await handleExportFitTest(message);
        break;

      case 'EXPORT_DIVIDERS':
        await handleExportDividers(message);
        break;

      case 'EXPORT_COMBINED':
        await handleExportCombined(message);
        break;

      case 'EXPORT_SPLIT':
        await handleSplitExport(message);
        break;

      case 'EXPORT_SPLIT_RANGE':
        await handleSplitExportRange(message);
        break;

      case 'IMPORT_MESH':
        await handleImportMesh(message);
        break;

      case 'CANCEL':
        cancelRequest(message.requestId);
        break;
    }
  })().finally(endMeshRequest);
});
