// src/server/binFiles.ts, bundled by scripts/build-bin-files-server.ts because
// api/ cannot resolve the app's `@/` imports. Vitest aliases the generated
// file to the source.
export {
  BIN_FILE_FORMATS,
  BIN_FILES_APP_VERSION,
  TooManyColorsError,
  designForFiles,
  layoutExportForFiles,
  layoutForFiles,
  makeBaseplateFile,
  makeBinFile,
  makeLayoutFile,
} from './_generated/binFiles.js';
export type {
  BinDesign,
  BinFile,
  BinFileFormat,
  DesignForFilesRefusal,
} from './_generated/binFiles.js';
