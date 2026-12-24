import type { TextFontFamily } from '@/shared/types/bin';

/** The file in `assets/` of each face, for code that reads them from disk. */
export const TEXT_FONT_FILES: Record<TextFontFamily, string> = {
  atkinson: 'AtkinsonHyperlegible-Regular.ttf',
  'atkinson-bold': 'AtkinsonHyperlegible-Bold.ttf',
  'jetbrains-mono': 'JetBrainsMono-Regular.ttf',
  'jetbrains-mono-bold': 'JetBrainsMono-Bold.ttf',
  'barlow-condensed': 'BarlowCondensed-SemiBold.ttf',
  poppins: 'Poppins-SemiBold.ttf',
  osifont: 'osifont.ttf',
  'allerta-stencil': 'AllertaStencil-Regular.ttf',
};
