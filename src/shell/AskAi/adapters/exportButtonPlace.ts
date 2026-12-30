import { BREAKPOINTS } from '@/core/constants';
import type { ExportButtonPlace } from '@/agent/contract/openExport';

/** Where the reader's screen has the Export button of the bin designer and the baseplate page. */
export const exportButtonPlace = (): ExportButtonPlace =>
  window.innerWidth < BREAKPOINTS.MD ? 'bottom' : 'header';

/** A phone on its side hides the layout's bottom bar (`.bottom-nav-fallback` in `src/index.css`). */
export const layoutExportButtonPlace = (): ExportButtonPlace =>
  window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches
    ? 'header'
    : exportButtonPlace();
