/** Keeps at most `max` lines; a cut ends the last kept line with an ellipsis. */
export function clampLines(
  lines: readonly string[],
  max: number,
  maxWidth: number,
  measure: (text: string) => number
): string[] {
  if (lines.length <= max) return [...lines];
  const kept = lines.slice(0, max);
  // Whole characters, so an emoji is never cut in half.
  const chars = Array.from(kept[max - 1] ?? '');
  while (chars.length > 0 && measure(`${chars.join('')}…`) > maxWidth) chars.pop();
  kept[max - 1] = `${chars.join('').trimEnd()}…`;
  return kept;
}
