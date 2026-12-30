import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';

/**
 * Reports a tool's code that does not load. Each use while the code is missing
 * loads it again, so only the first failure of a tool goes out.
 */
export function loadReporter(tool: string): (error: unknown) => void {
  let reported = false;
  return (error) => {
    if (reported) return;
    reported = true;
    captureException(error instanceof Error ? error : new Error(String(error)), {
      source: 'ask_ai_load_tool',
      tool,
    });
  };
}

/**
 * An adapter whose code loads apart from the main chunk. Until it loads, it
 * answers with the tool's bare place and no open design; each use while it is
 * missing tries the load again, so a chunk that failed offline loads with the
 * next question.
 */
export function lazyAdapter(load: () => Promise<AskAiAdapter>, place: string): AskAiAdapter {
  let loaded: AskAiAdapter | null = null;
  let loading: Promise<void> | null = null;
  const onLoad = new Set<() => void>();
  const report = loadReporter(place);
  const ready = (): Promise<void> => {
    if (loaded !== null) return Promise.resolve();
    loading ??= load().then(
      (adapter) => {
        loaded = adapter;
        const waiting = [...onLoad];
        onLoad.clear();
        for (const run of waiting) run();
      },
      (error: unknown) => {
        loading = null;
        report(error);
      }
    );
    return loading;
  };
  return {
    ready,
    place: () => {
      if (loaded === null) void ready();
      return loaded?.place() ?? place;
    },
    openDesign: (askedAt) => {
      if (loaded === null) void ready();
      return loaded?.openDesign(askedAt) ?? null;
    },
    onScreen: () => loaded?.onScreen?.(),
    baseplateScreen: (askedAt) => loaded?.baseplateScreen?.(askedAt) ?? null,
    // After the load, in the order called, so a clear never runs before its preview.
    preview: (call) => {
      void ready().then(() => loaded?.preview?.(call));
    },
    clearPreview: () => {
      void ready().then(() => loaded?.clearPreview?.());
    },
    loaded: () => loaded,
    settled: async () => {
      await ready();
      await loaded?.settled?.();
    },
    situation: {
      subscribe: (listener) => {
        let stop = loaded?.situation?.subscribe(listener);
        // A load that failed runs again with the next use, so the listener
        // waits for the load, not for one try.
        const follow = (): void => {
          stop = loaded?.situation?.subscribe(listener);
          listener();
        };
        if (loaded === null) {
          onLoad.add(follow);
          void ready();
        }
        return () => {
          onLoad.delete(follow);
          stop?.();
        };
      },
      get: () => loaded?.situation?.get() ?? 'default',
      subject: () => loaded?.situation?.subject?.(),
      fits: (id) => loaded?.situation?.fits?.(id) ?? true,
    },
    check: async () => {
      await ready();
      // No code, no checks: an empty list would read as a clean result.
      if (loaded === null) throw new Error('The checks did not load.');
      return (await loaded.check?.()) ?? [];
    },
    packsSmaller: async () => {
      await ready();
      return (await loaded?.packsSmaller?.()) ?? false;
    },
  };
}
