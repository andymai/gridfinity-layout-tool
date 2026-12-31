import { serverAnswers } from '@/shared/pwa/staleRecovery';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

const importPanel = () => import('@/features/ask-ai/components/AskAiPanel');

const load = () => lazyWithRetry(() => importPanel().then(namedExport('AskAiPanel')));

let panel: ReturnType<typeof load> | null = null;
let preloaded = false;

export function preloadAskAiPanel(): void {
  if (preloaded || !navigator.onLine) return;
  preloaded = true;
  void serverAnswers().then(async (answers) => {
    if (!answers) {
      preloaded = false;
      return;
    }
    try {
      await importPanel();
    } catch {
      // The next open loads the panel again, and shows the error if that fails too.
    }
  });
}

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
