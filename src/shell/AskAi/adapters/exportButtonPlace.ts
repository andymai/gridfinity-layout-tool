import { BREAKPOINTS } from '@/core/constants';
import type { ExportButtonPlace } from '@/agent/contract/openExport';

/** Where the reader's screen has the Export button of the open tool. */
export const exportButtonPlace = (): ExportButtonPlace =>
  window.innerWidth < BREAKPOINTS.MD ? 'bottom' : 'header';
