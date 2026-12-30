/// <reference types="node" />
/**
 * A bin's print file, made on the server as the designer's download makes it,
 * with Split off and the default print settings, and a layout's baseplate as
 * the baseplate page's one file per piece makes it. Bundled for api/ by
 * scripts/build-bin-files-server.ts; Vitest aliases the bundle to this file.
 *
 * The kernel and the fonts load from files: the worker's loader fetches Vite
 * `?url` assets, which Node has neither.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { OcctWasmAdapter, loadFont, registerKernel } from 'brepjs';
import { OcctKernel } from 'occt-wasm';
import { CONSTRAINTS } from '@/core/constants';
import { err, isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { DesignId, Layout } from '@/core/types';
import { buildBaseplateExportPieces } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import {
  baseplateDownload,
  layoutBaseplateExportInput,
} from '@/features/baseplate/utils/layoutBaseplateExport';
import {
  countLabelPlates,
  designForFiles,
  buildableLayout,
  linkedDesignsForFiles,
} from '@/features/bin-designer/domain';
import type { DesignForFilesRefusal } from '@/features/bin-designer/domain';
import { buildBinDownloadPayload } from '@/features/bin-designer/utils/binDownloadHelpers';
import {
  DEFAULT_EXPORT_FILE_NAME_CONFIG,
  generateFileName,
} from '@/features/bin-designer/utils/fileNaming';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { copyOnMove } from '@/features/generation/worker/copyOnMove';
import {
  latchOcct,
  startNewLatch,
  throwLatchedTrap,
  trapBehind,
} from '@/features/generation/worker/kernelTrapLatch';
import { exportCombinedPieces } from '@/features/generation/worker/generators/combinedExport';
import type { CombinedExportPieces } from '@/features/generation/worker/generators/combinedExport';
import { clearBaseplateCaches } from '@/features/generation/worker/generators/baseplateCaches';
import { clearAllCaches } from '@/features/generation/worker/generators/shapeCache';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import { TEXT_FONT_FILES } from '@/shared/fonts/fontFiles';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import type { BinParams, TextFontFamily } from '@/shared/types/bin';
import { wholeBinPartsBedFit } from '@/shared/utils/binSplitFit';
import { collectTextFontFamilies } from '@/shared/utils/textFonts';
import { readLayoutFile } from '@/shared/plan/readLayoutFile';
import { exportLayoutFiles } from '@/shell/layoutExport/exportLayoutFiles';
import { layoutZipBaseName } from '@/shell/layoutExport/layoutExportFiles';
import type { LoadedDesign } from '@/shell/layoutExport/planLayoutBinExport';
import { countLayoutBinFiles, layoutFileTooLarge } from '@/shared/plan/layoutPrintFiles';
import { inProcessBridge } from './inProcessBridge';

export { TooManyColorsError } from '@/shared/generation/export';
export { designForFiles };
export type { DesignForFilesRefusal };

export const BIN_FILE_FORMATS = ['stl', '3mf', 'step'] as const;
export type BinFileFormat = (typeof BIN_FILE_FORMATS)[number];

export const BIN_FILES_APP_VERSION: string = __APP_VERSION__;

export interface BinFile {
  readonly data: Uint8Array;
  readonly fileName: string;
  readonly contentType: string;
  /**
   * The trap of the first try, when this file took a second one, for the caller's log.
   * As text: the stack of an error object holds the kernel that threw it.
   */
  readonly trap?: string;
}

export interface BinDesign {
  readonly name: string;
  readonly params: BinParams;
}

/** Where the kernel WASM and the font files are: the repository root, as Vercel lays it out. */
const assetRoot = (): string => process.env.BIN_FILES_ASSET_ROOT ?? process.cwd();

/** The kernel WASM that scripts/build-bin-files-server.ts copies, from the asset root. */
export const KERNEL_WASM_COPY = 'api/_lib/binFiles/_generated/occt-wasm.wasm';

// Tests and dev read the package's own file, so a kernel bump needs no rebuild.
// The function reads the copy that its includeFiles ships.
function kernelWasmPath(): string {
  const own = path.join(assetRoot(), 'node_modules', 'occt-wasm', 'dist', 'occt-wasm.wasm');
  return existsSync(own) ? own : path.join(assetRoot(), KERNEL_WASM_COPY);
}

let kernelLoad: Promise<void> | null = null;

function ensureKernel(): Promise<void> {
  kernelLoad ??= (async () => {
    const wasm = await readFile(kernelWasmPath());
    const kernel = await OcctKernel.init({ wasm });
    const adapter = copyOnMove(OcctWasmAdapter.fromKernel(kernel));
    registerKernel('occt-wasm', latchOcct(kernel.getRawKernel(), kernel.getRawModule(), adapter));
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
 * may throw on it, which must not stop the replacement or the other caches.
 */
function discardKernel(): void {
  kernelLoad = null;
  for (const clear of [clearAllCaches, clearBaseplateCaches]) {
    try {
      clear();
    } catch {
      // The cache is dropped either way; only the disposal failed.
    }
  }
  startNewLatch();
}

/**
 * Makes a file, and discards the kernel if it trapped. The builders and the layout
 * export fall back on any error, so a trap can also be behind a file that looks good.
 */
async function onSoundKernel(make: () => Promise<BinFile>): Promise<BinFile> {
  try {
    const file = await make();
    throwLatchedTrap();
    return file;
  } catch (e) {
    const cause = trapBehind(e);
    if (isWasmTrap(cause)) discardKernel();
    throw cause;
  }
}

const textOf = (e: unknown): string => (e instanceof Error ? (e.stack ?? e.message) : String(e));

let exportQueue: Promise<unknown> = Promise.resolve();

/**
 * One file at a time per instance: the STEP compound reads the bin back from
 * the module-level `getLastSolid` after an await, so an overlapping export
 * would make it build the bin again. A trap also takes the kernel away from
 * every file in progress.
 *
 * A trapped file is made once more: a warm instance has the heap of the files
 * before it, and the new kernel starts with an empty one.
 */
function queued(make: () => Promise<BinFile>): Promise<BinFile> {
  const run = exportQueue.then(async () => {
    try {
      return await onSoundKernel(make);
    } catch (e) {
      if (!isWasmTrap(e)) throw e;
      const trap = textOf(e);
      try {
        return { ...(await onSoundKernel(make)), trap };
      } catch (again) {
        throw new Error(`${textOf(again)}\nBefore it, a first try: ${trap}`, { cause: again });
      }
    }
  });
  exportQueue = run.catch(() => undefined);
  return run;
}

/** The design's file, as the designer's download gives it with Split off. */
export function makeBinFile(design: BinDesign, format: BinFileFormat): Promise<BinFile> {
  return queued(() => makeBinFileNow(design, format));
}

/** A layout file as the app imports it, or the reasons that the app refuses it. */
export function layoutForFiles(json: string): Result<Layout, { readonly reason: string }> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return err({ reason: 'The layout file is not JSON.' });
  }
  const checked = readLayoutFile(raw);
  return checked.valid ? ok(checked.layout) : err({ reason: checked.errors.join(' ') });
}

export interface LayoutExportSource {
  readonly layout: Layout;
  /** Each design that a bin links to, or null when the file lacks it or the designer refuses it. */
  readonly loaded: readonly LoadedDesign[];
  /** The bin files that the export makes, as its planner groups the bins. */
  readonly binFiles: number;
}

/** A layout file with its `linkedDesigns`, as "export with designs" writes it. */
export function layoutExportForFiles(
  json: string
): Result<LayoutExportSource, { readonly reason: string }> {
  const read = layoutForFiles(json);
  if (!read.ok) return read;
  const layout = read.value;
  const { linkedDesigns } = JSON.parse(json) as { linkedDesigns?: unknown };
  const reads = linkedDesignsForFiles(linkedDesigns, layout);
  const loaded = reads.map(({ id, read: design }): LoadedDesign => ({
    id,
    design: design.ok
      ? {
          id,
          ...design.value,
          thumbnail: null,
          createdAt: FILE_TIME,
          updatedAt: FILE_TIME,
          exportFileNameConfig: null,
        }
      : null,
  }));
  const params = new Map(
    loaded.flatMap(({ id, design }) => (design ? [[id, design.params] as const] : []))
  );
  const paramsOf = (id: DesignId): BinParams | null => params.get(id) ?? null;
  const made = buildableLayout(layout, reads);
  const binFiles = countLayoutBinFiles(made, paramsOf);
  const labelPlates = countLabelPlates(made, paramsOf, DEFAULT_PRINT_SETTINGS.nozzleSizeMm);
  const tooLarge = layoutFileTooLarge({ binFiles, labelPlates });
  if (tooLarge !== null) return err({ reason: tooLarge });
  return ok({ layout, loaded, binFiles });
}

const FILE_TIME = new Date(0).toISOString();

/**
 * The layout export's ZIP, as the app's "Export layout" gives it with the
 * default print settings: each linked bin, its label plates, the baseplate
 * and the manifest. A bin with no design is not in it, as in the app.
 */
export function makeLayoutFile(
  source: LayoutExportSource,
  format: BinFileFormat
): Promise<BinFile> {
  return queued(async () => {
    await ensureKernel();
    const result = await exportLayoutFiles({
      ...source,
      printSettings: DEFAULT_PRINT_SETTINGS,
      splitMode: 'equal',
      format,
      zipBaseName: layoutZipBaseName(source.layout.name),
      fileNameConfig: DEFAULT_EXPORT_FILE_NAME_CONFIG,
      bridge: inProcessBridge(ensureFonts),
      pool: null,
      resolveMeshAsset: () => Promise.resolve(null),
    });
    if (result.kind === 'projectFailed') throw result.projectError;
    if (result.kind !== 'zip') throw new Error('The layout export made no file.');
    return {
      data: new Uint8Array(await result.zip.arrayBuffer()),
      fileName: result.fileName,
      contentType: CONTENT_TYPES.zip,
    };
  });
}

/**
 * The layout's baseplate, as the baseplate page gives it with one file per piece:
 * one file, or a ZIP of the pieces for the layout's print bed with the print guide.
 */
export function makeBaseplateFile(layout: Layout, format: BinFileFormat): Promise<BinFile> {
  return queued(() => makeBaseplateFileNow(layout, format));
}

const ensureFonts = async (families: readonly TextFontFamily[]): Promise<void> => {
  await Promise.all(families.map(ensureFont));
};

async function makeBaseplateFileNow(layout: Layout, format: BinFileFormat): Promise<BinFile> {
  await ensureKernel();
  const pieces = await buildBaseplateExportPieces(
    inProcessBridge(ensureFonts),
    null,
    layoutBaseplateExportInput(layout, {
      format,
      fileNameConfig: DEFAULT_EXPORT_FILE_NAME_CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
    })
  );
  const { blob, fileName } = baseplateDownload(pieces, format);
  return {
    data: new Uint8Array(await blob.arrayBuffer()),
    fileName,
    contentType: fileName.endsWith('.zip') ? CONTENT_TYPES.zip : CONTENT_TYPES[format],
  };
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
