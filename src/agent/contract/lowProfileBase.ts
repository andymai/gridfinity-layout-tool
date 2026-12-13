import { LOW_PROFILE_BAND_CUT_MM } from '@/shared/printSettings/gridfinityGeometry';

export function formatLowProfileBase(): string {
  return `Low-profile base: on. The baseplate is ${LOW_PROFILE_BAND_CUT_MM} mm lower, and each bin with Gridfinity feet gains ${LOW_PROFILE_BAND_CUT_MM} mm of room inside at the same height. A bin with a flat or lid base gains nothing. Standard bins still fit.`;
}
