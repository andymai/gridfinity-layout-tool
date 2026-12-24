/** Marks what is selected, being edited or proposed on a model, in 3D and in 2D. */
export const SCENE_HIGHLIGHT = '#3b82f6';
export const SCENE_HIGHLIGHT_ON_BLUE = '#f59e0b';

/** Hue in degrees, or null for a color too gray to have one. */
function hueOf(hexColor: string): number | null {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hexColor.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (chroma < 0.25) return null;
  if (max === r) return (60 * ((g - b) / chroma) + 360) % 360;
  return max === g ? 120 + (60 * (b - r)) / chroma : 240 + (60 * (r - g)) / chroma;
}

/** Goes round through red where `from` is the higher of the two. */
export function hasHueBetween(hexColor: string, from: number, to: number): boolean {
  const hue = hueOf(hexColor);
  if (hue === null) return false;
  return from < to ? hue > from && hue < to : hue > from || hue < to;
}

/** Whether the scene highlight would disappear against a model of this color. */
export function isHighlightLost(modelColor: string): boolean {
  return hasHueBetween(modelColor, 185, 250);
}

interface SceneMark {
  readonly color: string;
  /** The hues that would swallow it. */
  readonly from: number;
  readonly to: number;
}

/** In order of preference. */
const HIGHLIGHTS: readonly SceneMark[] = [
  { color: SCENE_HIGHLIGHT, from: 185, to: 250 },
  { color: SCENE_HIGHLIGHT_ON_BLUE, from: 15, to: 65 },
  { color: '#d946ef', from: 270, to: 335 },
  { color: '#22c55e', from: 90, to: 170 },
];
const WARNINGS: readonly SceneMark[] = [
  { color: '#ef4444', from: 335, to: 25 },
  { color: '#d946ef', from: 270, to: 335 },
  { color: '#f59e0b', from: 15, to: 65 },
];

function clearestOf(marks: readonly SceneMark[], around: readonly string[]): string {
  const clearUntil = marks.map(({ from, to }) => {
    const clash = around.findIndex((color) => hasHueBetween(color, from, to));
    return clash === -1 ? around.length : clash;
  });
  return marks[clearUntil.indexOf(Math.max(...clearUntil))].color;
}

/**
 * A highlight that stands out from the colors around it. List them with the most
 * important first: when every highlight clashes with one, the clash that counts
 * least decides.
 */
export function sceneHighlight(...around: readonly string[]): string {
  return clearestOf(HIGHLIGHTS, around);
}

/** Marks a problem on a model, where its highlight can show too. */
export function sceneWarning(...around: readonly string[]): string {
  return clearestOf(WARNINGS, [sceneHighlight(...around), ...around]);
}
