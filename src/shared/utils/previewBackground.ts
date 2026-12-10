/** `'theme'` follows the light/dark theme; a hex color stays the same in both. */
export type PreviewBackground = 'theme' | `#${string}`;

const HEX_COLOR = /^#[0-9a-f]{6}$/;

export function isPreviewBackground(value: unknown): value is PreviewBackground {
  return value === 'theme' || (typeof value === 'string' && HEX_COLOR.test(value));
}

/** Accepts `#rgb` and `#rrggbb` in any case; returns the stored lowercase form, or null. */
export function parsePreviewBackgroundHex(input: string): PreviewBackground | null {
  const raw = input.trim().toLowerCase();
  const hex = raw.startsWith('#') ? raw.slice(1) : raw;
  const full = /^[0-9a-f]{3}$/.test(hex)
    ? hex
        .split('')
        .map((c) => c + c)
        .join('')
    : hex;
  const value = `#${full}`;
  return isPreviewBackground(value) ? value : null;
}

export interface PreviewBackgroundPreset {
  readonly value: PreviewBackground;
  readonly nameKey: string;
}

export const PREVIEW_BACKGROUND_PRESETS: readonly PreviewBackgroundPreset[] = [
  { value: 'theme', nameKey: 'previewBackground.theme' },
  { value: '#ffffff', nameKey: 'previewBackground.white' },
  { value: '#d9dadc', nameKey: 'previewBackground.lightGrey' },
  { value: '#8c8f94', nameKey: 'previewBackground.midGrey' },
  { value: '#34363b', nameKey: 'previewBackground.charcoal' },
  { value: '#0b0b0d', nameKey: 'previewBackground.black' },
  { value: '#3d5a80', nameKey: 'previewBackground.blue' },
  { value: '#4f6b58', nameKey: 'previewBackground.green' },
  { value: '#e6dccb', nameKey: 'previewBackground.beige' },
];
