import { hexChannels, hexContrast, linearize, relativeLuminance } from '@/shared/utils/color';

// Hex strings, not three.js colors: a module that needs three.js gets its own
// file in the build, because surfaces without a scene share this folder.

const DARK_EDGE = '#000000';
const LIGHT_EDGE = '#6b7484';

/** Light that a pure black model gives off, and the luminance at which a model needs none. */
const BLACK_LIFT = 0.024;
const LIFT_END = 0.08;

/** About how much of a model's own color shows in X-ray. */
const XRAY_SHARE = 0.3;

function toHex(channels: readonly number[]): string {
  const byte = (c: number) => Math.round(Math.min(1, c) * 255);
  return `#${channels.map((c) => byte(c).toString(16).padStart(2, '0')).join('')}`;
}

/** Linear light to sRGB, both from 0 to 1. */
function encode(linear: number): number {
  return linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
}

function lift(modelColor: string): number {
  return BLACK_LIFT * Math.max(0, 1 - relativeLuminance(...hexChannels(modelColor)) / LIFT_END);
}

/** The color that a model in X-ray shows on this backdrop. The canvas blends sRGB values. */
export function seenThrough(modelColor: string, backdrop: string): string {
  const behind = hexChannels(backdrop);
  return toHex(hexChannels(modelColor).map((c, i) => behind[i] + (c - behind[i]) * XRAY_SHARE));
}

export function edgeColorOn(modelColor: string): string {
  return hexContrast(LIGHT_EDGE, modelColor) > hexContrast(DARK_EDGE, modelColor)
    ? LIGHT_EDGE
    : DARK_EDGE;
}

/**
 * Neutral light that a near-black model gives off. The scene lights only scale
 * a color, so they cannot tell the faces of a black model from a dark backdrop.
 */
export function liftOf(modelColor: string): string {
  const light = encode(lift(modelColor));
  return toHex([light, light, light]);
}

/** The emissive color of a model that glows in its own color at `intensity`, with its lift. */
export function glowOf(modelColor: string, intensity: number): string {
  const extra = lift(modelColor) / intensity;
  return toHex(hexChannels(modelColor).map((c) => encode(linearize(c) + extra)));
}
