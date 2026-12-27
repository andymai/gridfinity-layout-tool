/**
 * Handlers for the generic item-type messages. `GENERATE_ITEM` resolves the
 * registered generator by `item.structure.kind` and runs it through the shared
 * `runGeneration` machinery (cancellation, progress, perf, MESH_RESULT).
 * `EXPORT_ITEM` mirrors the baseplate export via `runExport`.
 */
import type { GenerateItemMessage, ExportItemMessage } from '../../bridge/types';
import { getItemGenerator } from '../items/generatorRegistry';
import {
  runGeneration,
  runPreview,
  runExport,
  reportProgress,
  getActiveRequestId,
  classifyExportError,
  formatError,
  respond,
} from './workerContext';

export async function handleGenerateItem(message: GenerateItemMessage): Promise<void> {
  const { item, requestId } = message.payload;
  const build = (): void =>
    runGeneration(
      (signal) =>
        getItemGenerator(item.structure.kind).generate(
          item,
          (stage, progress) => {
            if (getActiveRequestId() !== requestId) return;
            reportProgress(requestId, stage as 'base' | 'shell' | 'features' | 'merge', progress);
          },
          false,
          signal
        ),
      requestId,
      'ItemGen',
      true
    );
  // Async pre-pass (asset decode, module load) — must complete before the
  // strictly synchronous runGeneration pipeline starts. A pre-pass failure
  // must respond ERROR here: nothing downstream would, and the bridge would
  // hang until its generation timeout hard-resets the worker.
  try {
    await runPreview(requestId, build, async () => {
      await getItemGenerator(item.structure.kind).prepare?.(item);
    });
  } catch (e) {
    respond({ type: 'ERROR', requestId, error: formatError(e) });
  }
}

export async function handleExportItem(message: ExportItemMessage): Promise<void> {
  const { item, requestId, format, tolerance, angularTolerance } = message.payload;
  await runExport(
    requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      // Same pre-pass as generation (fonts, decoded assets): an export can land
      // on a worker that never generated this item.
      await getItemGenerator(item.structure.kind).prepare?.(item);
      const result = await getItemGenerator(item.structure.kind).export(
        item,
        format,
        tolerance,
        angularTolerance
      );
      return { data: result.data, format, fileName: result.fileName };
    },
    'Item export failed',
    (p) => [p.data],
    classifyExportError
  );
}
