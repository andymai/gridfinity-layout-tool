import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Layout } from '@/core/types';
import { isZipDownload } from '@/features/baseplate/utils/exportedParts';
import { FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import { packagePiecesAsZip } from '@/shared/generation/zipExport';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';
import type {
  BaseplateExportPieces,
  BaseplateExportPrintSettings,
  BuildBaseplateExportInput,
} from './buildBaseplateExportPieces';

/** The baseplate export of a layout, split for the layout's print bed. */
export function layoutBaseplateExportInput(
  layout: Layout,
  options: {
    readonly format: ExportFileFormat;
    readonly fileNameConfig: ExportFileNameConfig;
    readonly printSettings: BaseplateExportPrintSettings;
    readonly onProgress?: BuildBaseplateExportInput['onProgress'];
  }
): BuildBaseplateExportInput {
  return {
    baseplateParams: layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
    drawerWidth: layout.drawer.width,
    drawerDepth: layout.drawer.depth,
    drawerOutline: layout.drawer.outline,
    gridUnitMm: layout.gridUnitMm,
    gridUnitMmY: effectiveGridUnitMmY(layout),
    magnetAnchor: layout.magnetAnchor,
    lowProfileBase: layout.lowProfileBase,
    fractionalEdgeX: layout.drawer.fractionalEdgeX ?? 'end',
    fractionalEdgeY: layout.drawer.fractionalEdgeY ?? 'end',
    gridShiftX: layout.drawer.gridShiftX ?? 0,
    gridShiftY: layout.drawer.gridShiftY ?? 0,
    printBedWidthMm: layout.printBedSize,
    printBedDepthMm: layout.printBedDepth ?? layout.printBedSize,
    splitEnabled: true,
    ...options,
  };
}

/** One un-split plate downloads as its file; everything else is a ZIP with the guide. */
export function baseplateDownload(
  result: BaseplateExportPieces,
  format: ExportFileFormat
): { readonly blob: Blob; readonly fileName: string } {
  const { pieces, guideText, assemblyImage, baseNameNoExt, extension } = result;
  if (!isZipDownload(pieces.length, guideText !== '')) {
    return {
      blob: new Blob([pieces[0].data], { type: FORMAT_MIME_TYPES[format] }),
      fileName: `${baseNameNoExt}${extension}`,
    };
  }
  return {
    blob: packagePiecesAsZip(
      pieces,
      baseNameNoExt,
      extension,
      guideText ? [{ name: 'print-guide.txt', content: guideText }] : undefined,
      assemblyImage ? [{ path: 'assembly-map.png', data: assemblyImage }] : undefined
    ),
    fileName: `${result.archiveNameNoExt ?? baseNameNoExt}.zip`,
  };
}
