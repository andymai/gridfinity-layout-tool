/**
 * EXPORT, EXPORT_BASEPLATE, EXPORT_DIVIDERS, and EXPORT_COMBINED message handlers.
 */

import type {
  ExportMessage,
  ExportBaseplateMessage,
  ExportBaseplateMarginMessage,
  ExportConnectorKeyMessage,
  ExportConnectorSampleMessage,
  ExportLabelPlatesMessage,
  ExportLabelFitSampleMessage,
  ExportSlideFitSampleMessage,
  ExportDividerFitSampleMessage,
  ExportFitTestMessage,
  ExportDividersMessage,
  ExportCombinedMessage,
  CombinedExportPiece,
} from '../../bridge/types';
import { exportBin } from '../generators/binGenerator';
import { exportCombinedPieces } from '../generators/combinedExport';
import { exportBaseplate, exportConnectorKey } from '../generators/baseplateGenerator';
import { exportMargin } from '../generators/baseplateMargin';
import { exportConnectorSample } from '../generators/connectorSample';
import {
  exportLabelPlates,
  plateTextFits,
} from '@/features/generation/worker/generators/labelPlateBuilder';
import { exportLabelTextOverflow } from '@/features/generation/worker/generators/labelTextFit';
import { floorTextReport } from '@/features/generation/worker/generators/floorTextReport';
import { exportLabelFitSample } from '../generators/labelFitSample';
import { exportDividers } from '../generators/dividerExport';
import { exportSlideFitSample } from '../generators/slideFitSample';
import { exportDividerFitSample } from '../generators/dividerFitSample';
import { exportFitTestSlice } from '../generators/fitTestSlice';
import { exportFitTestOutline } from '../generators/fitTestOutline';
import { throwLatchedTrap } from '../kernelTrapLatch';
import { ensureDesignFonts, ensureFontsLoaded } from '../wasmInstantiator';
import {
  runExport,
  reportProgress,
  classifyExportError,
  extractExportTransferBuffers,
  latchOutOfMemory,
} from './workerContext';

export async function handleExport(message: ExportMessage): Promise<void> {
  const payload = message.payload;
  await ensureDesignFonts(payload.params);
  await runExport(
    payload.requestId,
    'EXPORT_RESULT',
    async () => {
      const result = await exportBin(payload.params, payload.format, (p) =>
        reportProgress(payload.requestId, 'merge', p)
      );
      return {
        data: result.data,
        format: payload.format,
        fileName: result.fileName,
        faceGroups: result.faceGroups,
        ...floorTextReport(payload.params),
      };
    },
    'Export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportBaseplate(message: ExportBaseplateMessage): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportBaseplate(
        payload.params,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Baseplate export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportBaseplateMargin(
  message: ExportBaseplateMarginMessage
): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportMargin(
        payload.params,
        payload.margin,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Margin rail export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportConnectorKey(message: ExportConnectorKeyMessage): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportConnectorKey(
        payload.params,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Connector key export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportConnectorSample(
  message: ExportConnectorSampleMessage
): Promise<void> {
  const payload = message.payload;
  // INIT loads the eager set, but a font fetch that failed then is only retried
  // when the family is next requested — so re-ensure here, or a stale/missing
  // asset ships a textless tray with no recovery. Mirrors handleGenerate.
  await ensureFontsLoaded(['jetbrains-mono']);
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportConnectorSample(
        payload.params,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Connector sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportLabelPlates(message: ExportLabelPlatesMessage): Promise<void> {
  const payload = message.payload;
  await ensureFontsLoaded([payload.options.textDefaults.font]);
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportLabelPlates(payload.plates, payload.options, payload.format);
      const textOverflowCount = payload.plates.filter(
        (spec) => !plateTextFits(spec, payload.options)
      ).length;
      return {
        data: result.data,
        format: payload.format,
        fileName: result.fileName,
        faceGroups: result.faceGroups,
        ...(textOverflowCount > 0 ? { textOverflowCount } : {}),
      };
    },
    'Label plate export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportLabelFitSample(
  message: ExportLabelFitSampleMessage
): Promise<void> {
  const payload = message.payload;
  // Re-ensure the label font, same reason as handleExportConnectorSample.
  await ensureFontsLoaded(['jetbrains-mono']);
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportLabelFitSample(payload.format, payload.nozzleSizeMm);
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Label fit sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportSlideFitSample(
  message: ExportSlideFitSampleMessage
): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportSlideFitSample(payload.format, payload.slide);
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Slide fit sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportDividerFitSample(
  message: ExportDividerFitSampleMessage
): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportDividerFitSample(payload.params, payload.format);
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Divider fit sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

/**
 * Export the cutout fit test, as the card or as its outline. Either runs a full
 * export-quality generation (both are cut from the real solid), so it takes the
 * bin's own timeout rather than the fixed coupon ceiling.
 */
export async function handleExportFitTest(message: ExportFitTestMessage): Promise<void> {
  const payload = message.payload;
  await ensureDesignFonts(payload.params);
  await runExport(
    payload.requestId,
    'FIT_TEST_EXPORT_RESULT',
    async () => {
      reportProgress(payload.requestId, 'merge', 0);
      const result =
        payload.mode === 'outline'
          ? await exportFitTestOutline(payload.params, payload.format, {
              size: payload.outline,
              bed: payload.bed,
            })
          : await exportFitTestSlice(payload.params, payload.format, {
              thicknessMm: payload.thicknessMm,
              stamp: payload.stamp,
              bed: payload.bed,
            });
      reportProgress(payload.requestId, 'merge', 1);
      return {
        pieces: result.pieces,
        fileName: result.fileName,
        blockedSeams: result.blockedSeams,
      };
    },
    'Fit test export failed',
    extractExportTransferBuffers,
    classifyExportError
  );
}

export async function handleExportDividers(message: ExportDividersMessage): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'DIVIDERS_EXPORT_RESULT',
    async () => {
      const result = await exportDividers(payload.params);
      return { data: result.data, fileName: result.fileName };
    },
    'Divider export failed',
    (p) => [p.data],
    classifyExportError
  );
}

/**
 * Combined bin + companions export. Returns labeled pieces for the main thread
 * to package per format; see `exportCombinedPieces`.
 */
export async function handleExportCombined(message: ExportCombinedMessage): Promise<void> {
  const { payload } = message;
  const { requestId, ...input } = payload;
  await ensureDesignFonts(input.params);

  await runExport(
    requestId,
    'COMBINED_EXPORT_RESULT',
    async () => {
      // First, because it calls the kernel: no call may follow the trap of a partial result.
      const labelTextOverflow = input.only ? [] : exportLabelTextOverflow(input.params);
      const floorText = input.only ? {} : floorTextReport(input.params);
      throwLatchedTrap();
      const result = await exportCombinedPieces(input, {
        onProgress: (p) => reportProgress(requestId, 'merge', p),
        canResumeAfter: latchOutOfMemory,
        throwHiddenTrap: throwLatchedTrap,
      });
      return {
        ...result,
        ...(labelTextOverflow.length > 0 ? { labelTextOverflow } : {}),
        ...floorText,
      };
    },
    'Combined export failed',
    (p) => p.pieces.map((piece: CombinedExportPiece) => piece.data),
    classifyExportError,
    (p) => p.unfinished !== undefined
  );
}
