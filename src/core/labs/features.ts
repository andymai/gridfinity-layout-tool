import type { FeatureFlag } from './types';

export const FEATURE_FLAGS = [
  {
    id: 'brepkit_kernel',
    name: 'Alternative 3D Engine',
    description:
      'Try an alternative 3D engine for generating your bin models. Uses less memory and loads quicker than the default engine.',
    risk: 'high',
    warning:
      'This engine is still in development. Exported models may have geometry defects or look different than expected. Reload the page after toggling.',
  },
  {
    id: 'show_generation_perf',
    name: 'Generation Performance Overlay',
    description:
      'Show a small overlay in the bin designer with per-stage timings, cache hit rates, hex-center counts, and recent generation history. Useful for diagnosing slow bins and validating optimizations.',
    risk: 'low',
  },
  {
    id: 'sliding_tray',
    name: 'Sliding Tray',
    description:
      'Add a rail to a bin and a companion tray that slides along it, so small parts ride above the bin floor and pull aside to reach what is underneath.',
    risk: 'medium',
    warning:
      'Unfinished. The rail and tray geometry is still changing, the printed fit is unverified, and a design saved with a tray may not reopen the same way once this ships.',
  },
  {
    id: 'places',
    name: 'Find What Your Bins Hold',
    description:
      'Say what each bin holds, then find it in any layout from the command palette (Ctrl/Cmd+K) or the layouts sheet on a phone, and jump straight to it. Folders become places, areas and storage units.',
    risk: 'low',
  },
  {
    // Shows only while the server's app door is open for the reader too (`useAskAiStore`).
    id: 'ask_ai',
    nameKey: 'labs.askAi.name',
    descriptionKey: 'labs.askAi.description',
    risk: 'low',
  },
  {
    // Kept out of the Labs tab until the scan dialog asks before it uploads a photo.
    id: 'server_trace',
    name: 'Sharper Tool Outlines',
    description:
      'Trace tool photos at full resolution on a GPU server, for sharper outlines of thin and shiny tools.',
    risk: 'medium',
    warning:
      'Sends the photo to a server to trace it. Offline, or when the server is busy, the trace runs on this device as before.',
  },
] as const satisfies readonly FeatureFlag[];

export type FeatureId = (typeof FEATURE_FLAGS)[number]['id'];

export function getFeature(id: string): FeatureFlag | undefined {
  return FEATURE_FLAGS.find((f) => f.id === id);
}
