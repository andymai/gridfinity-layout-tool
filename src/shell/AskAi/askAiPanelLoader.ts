import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

const load = () =>
  lazyWithRetry(() =>
    import('@/features/ask-ai/components/AskAiPanel').then(namedExport('AskAiPanel'))
  );

let panel: ReturnType<typeof load> | null = null;

/** The panel's code, loaded once for the page. */
export function askAiPanel(): ReturnType<typeof load> {
  panel ??= load();
  return panel;
}

/** A load that failed keeps its rejected import, so after an offline miss the next open loads anew. */
export function reloadAskAiPanel(): ReturnType<typeof load> {
  panel = load();
  return panel;
}
