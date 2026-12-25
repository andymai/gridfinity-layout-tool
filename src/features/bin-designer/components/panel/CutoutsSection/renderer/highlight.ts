import * as THREE from 'three';
import { usePreviewColor } from '@/features/bin-designer/hooks/usePreviewColor';
import { hasHueBetween, SCENE_HIGHLIGHT, sceneHighlight } from '@/shared/utils/sceneHighlight';
import { ACCENT_COLOR_HEX, HANDLE_COLOR, SPLIT_COLOR, SPLIT_COLOR_ON_PINK } from './constants';

interface HighlightColors {
  readonly accent: THREE.Color;
  readonly handle: THREE.Color;
  readonly handleBorder: THREE.Color;
}

export const HIGHLIGHT: HighlightColors = {
  accent: new THREE.Color(ACCENT_COLOR_HEX),
  handle: new THREE.Color(HANDLE_COLOR),
  handleBorder: new THREE.Color('#b45309'),
};

const HIGHLIGHT_ON_AMBER: HighlightColors = {
  accent: new THREE.Color(SCENE_HIGHLIGHT),
  handle: new THREE.Color('#60a5fa'),
  handleBorder: new THREE.Color('#1d4ed8'),
};

/** The same instances every time, so a memo can depend on them. */
export function highlightFor(binColor: string): HighlightColors {
  return hasHueBetween(binColor, 15, 65) ? HIGHLIGHT_ON_AMBER : HIGHLIGHT;
}

export function useHighlight(): HighlightColors {
  return highlightFor(usePreviewColor());
}

const pathColors = new Map<string, THREE.Color>();

/** A path's points and curve handles, told apart from its outline and from the bin. */
export function pathColorFor(binColor: string): THREE.Color {
  const hex = sceneHighlight(binColor, `#${highlightFor(binColor).accent.getHexString()}`);
  const known = pathColors.get(hex) ?? new THREE.Color(hex);
  pathColors.set(hex, known);
  return known;
}

export function usePathColor(): THREE.Color {
  return pathColorFor(usePreviewColor());
}

/** The line across a split pocket, told apart from the selection and from the bin. */
export function splitColorFor(binColor: string): string {
  return hasHueBetween(binColor, 255, 355) ? SPLIT_COLOR_ON_PINK : SPLIT_COLOR;
}
