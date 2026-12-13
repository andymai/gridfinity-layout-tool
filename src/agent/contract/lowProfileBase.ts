import { LOW_PROFILE_BAND_CUT_MM } from '@/shared/printSettings/gridfinityGeometry';

export function formatLowProfileBase(): string {
  return `Low-profile base: on. The baseplate is ${LOW_PROFILE_BAND_CUT_MM} mm lower, and each bin gains ${LOW_PROFILE_BAND_CUT_MM} mm of room inside at the same height. Standard bins still fit.`;
}
