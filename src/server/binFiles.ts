/// <reference types="node" />
/**
 * A bin's print file, made on the server as the designer's download makes it,
 * with Split off and the default print settings. Bundled for api/ by
 * scripts/build-bin-files-server.ts; Vitest aliases the bundle to this file.
 *
 * The kernel and the fonts load from files: the worker's loader fetches Vite
 * `?url` assets, which Node has neither.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { OcctWasmAdapter, loadFont, registerKernel } from 'brepjs';
import { OcctKernel } from 'occt-wasm';
import { CONSTRAINTS } from '@/core/constants';
import { isErr } from '@/core/result';
import { designForFiles } from '@/features/bin-designer/domain';
import type { DesignForFilesRefusal } from '@/features/bin-designer/domain';
import { buildBinDownloadPayload } from '@/features/bin-designer/utils/binDownloadHelpers';
import {
  DEFAULT_EXPORT_FILE_NAME_CONFIG,
  generateFileName,
} from '@/features/bin-designer/utils/fileNaming';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { copyOnMove } from '@/features/generation/worker/copyOnMove';
import { exportCombinedPieces } from '@/features/generation/worker/generators/combinedExport';
import type { CombinedExportPieces } from '@/features/generation/worker/generators/combinedExport';
import { clearAllCaches } from '@/features/generation/worker/generators/shapeCache';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import { TEXT_FONT_FILES } from '@/shared/fonts/fontFiles';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import type { BinParams, TextFontFamily } from '@/shared/types/bin';
import { wholeBinPartsBedFit } from '@/shared/utils/binSplitFit';
import { collectTextFontFamilies } from '@/shared/utils/textFonts';

export { designForFiles };
export type { DesignForFilesRefusal };

export const BIN_FILE_FORMATS = ['stl', '3mf', 'step'] as const;
export type BinFileFormat = (typeof BIN_FILE_FORMATS)[number];

export const BIN_FILES_APP_VERSION: string = __APP_VERSION__;

export interface BinFile {
  readonly data: Uint8Array;
  readonly fileName: string;
  readonly contentType: string;
}

export interface BinDesign {
  readonly name: string;
  readonly params: BinParams;
}

/** Where the kernel WASM and the font files are: the repository root, as Vercel lays it out. */
const assetRoot = (): string => process.env.BIN_FILES_ASSET_ROOT ?? process.cwd();

let kernelLoad: Promise<void> | null = null;

function ensureKernel(): Promise<void> {
  kernelLoad ??= (async () => {
    const wasm = await readFile(
      path.join(assetRoot(), 'node_modules', 'occt-wasm', 'dist', 'occt-wasm.wasm')
    );
    const kernel = await OcctKernel.init({ wasm });
    registerKernel('occt-wasm', copyOnMove(OcctWasmAdapter.fromKernel(kernel)));
  })().catch((e: unknown) => {
    kernelLoad = null;
    throw e;
  });
  return kernelLoad;
}

const fontLoads = new Map<TextFontFamily, Promise<void>>();

function ensureFont(family: TextFontFamily): Promise<void> {
  const existing = fontLoads.get(family);
  if (existing) return existing;
  const load = (async () => {
    const file = path.join(
      assetRoot(),
      'src',
      'shared',
      'fonts',
      'assets',
      TEXT_FONT_FILES[family]
    );
    const bytes = await readFile(file);
    const result = await loadFont(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      family
    );
    if (isErr(result)) throw new Error(`Font load failed for ${family}: ${result.error.message}`);
  })().catch((e: unknown) => {
    fontLoads.delete(family);
    throw e;
  });
  fontLoads.set(family, load);
  return load;
}

const CONTENT_TYPES: Record<BinFileFormat | 'zip', string> = {
  stl: 'model/stl',
  '3mf': 'model/3mf',
  step: 'model/step',
  zip: 'application/zip',
};

/**
 * A trapped instance is corrupted (see `isWasmTrap`), so the next file loads a
 * fresh kernel. The caches hold handles into the dead heap; their disposers
 * may throw on it, which must not stop the replacement.
 */
function discardKernel(): void {
  kernelLoad = null;
  try {
    clearAllCaches();
  } catch {
    // The caches are dropped either way; only the disposal failed.
  }
}

let exportQueue: Promise<unknown> = Promise.resolve();

/**
 * The design's file, as the designer's download gives it with Split off.
 *
 * One file at a time per instance: the STEP compound reads the bin back from
 * the module-level `getLastSolid` after an await, so an overlapping export
 * would put another design's bin beside this one's companions.
 */
export function makeBinFile(design: BinDesign, format: BinFileFormat): Promise<BinFile> {
  const run = exportQueue.then(async () => {
    try {
      return await makeBinFileNow(design, format);
    } catch (e) {
      if (isWasmTrap(e)) discardKernel();
      throw e;
    }
  });
  exportQueue = run.catch(() => undefined);
  return run;
}

async function makeBinFileNow(design: BinDesign, format: BinFileFormat): Promise<BinFile> {
  const { name, params } = design;
  await ensureKernel();
  await Promise.all([...new Set(collectTextFontFamilies(params))].map(ensureFont));

  const nozzle = DEFAULT_PRINT_SETTINGS.nozzleSizeMm;
  const bed = CONSTRAINTS.PRINT_BED_MM_DEFAULT;
  const pieces: CombinedExportPieces = await exportCombinedPieces({
    params: withSocketNozzle(params, nozzle),
    format: format === 'step' ? 'step' : 'stl',
    bedFit: wholeBinPartsBedFit(params, nozzle, bed, bed),
  });

  const fileName = generateFileName(params, format, DEFAULT_EXPORT_FILE_NAME_CONFIG, name);
  const threeMFContext =
    format === '3mf'
      ? {
          modelName: name,
          threeMFPrintSettings: buildThreeMFPrintSettings(
            DEFAULT_PRINT_SETTINGS,
            estimatePrint(params, DEFAULT_PRINT_SETTINGS)
          ),
        }
      : null;
  const { blob, downloadName } = buildBinDownloadPayload(
    format,
    pieces,
    params,
    fileName,
    threeMFContext
  );
  return {
    data: new Uint8Array(await blob.arrayBuffer()),
    fileName: downloadName,
    contentType: downloadName.endsWith('.zip') ? CONTENT_TYPES.zip : CONTENT_TYPES[format],
  };
}
