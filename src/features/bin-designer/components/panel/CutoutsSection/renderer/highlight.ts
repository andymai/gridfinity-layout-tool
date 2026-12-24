import * as THREE from 'three';
import { usePreviewColor } from '@/features/bin-designer/hooks/usePreviewColor';
import { isHighlightLost, SCENE_HIGHLIGHT_ON_BLUE } from '@/shared/utils/color';
import { ACCENT_COLOR_HEX, HANDLE_COLOR } from './constants';

interface HighlightColors {
  readonly accent: THREE.Color;
  readonly handle: THREE.Color;
  readonly handleBorder: THREE.Color;
}

export const HIGHLIGHT: HighlightColors = {
  accent: new THREE.Color(ACCENT_COLOR_HEX),
  handle: new THREE.Color(HANDLE_COLOR),
  handleBorder: new THREE.Color('#1d4ed8'),
};

const HIGHLIGHT_ON_BLUE: HighlightColors = {
  accent: new THREE.Color(SCENE_HIGHLIGHT_ON_BLUE),
  handle: new THREE.Color('#fbbf24'),
  handleBorder: new THREE.Color('#b45309'),
};

/** The same instances every time, so a memo can depend on them. */
export function highlightFor(binColor: string): HighlightColors {
  return isHighlightLost(binColor) ? HIGHLIGHT_ON_BLUE : HIGHLIGHT;
}

export function useHighlight(): HighlightColors {
  return highlightFor(usePreviewColor());
}
