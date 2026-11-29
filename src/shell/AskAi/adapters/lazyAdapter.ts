import type { AskAiAdapter } from '@/features/ask-ai/adapter';

/**
 * An adapter whose code loads apart from the main chunk. Until it loads, it
 * answers with the tool's bare place and no open design; each use while it is
 * missing tries the load again, so a chunk that failed offline loads with the
 * next question.
 */
export function lazyAdapter(load: () => Promise<AskAiAdapter>, place: string): AskAiAdapter {
  let loaded: AskAiAdapter | null = null;
  let loading: Promise<void> | null = null;
  const ready = (): Promise<void> => {
    if (loaded !== null) return Promise.resolve();
    loading ??= load().then(
      (adapter) => {
        loaded = adapter;
      },
      () => {
        loading = null;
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
    openDesign: () => {
      if (loaded === null) void ready();
      return loaded?.openDesign() ?? null;
    },
    // After the load, in the order called, so a clear never runs before its preview.
    preview: (call) => {
      void ready().then(() => loaded?.preview?.(call));
    },
    clearPreview: () => {
      void ready().then(() => loaded?.clearPreview?.());
    },
    prepareChange: async (call) => {
      await ready();
      return (await loaded?.prepareChange?.(call)) ?? null;
    },
    applyChange: async (call, mutations) => {
      await ready();
      if (loaded?.applyChange === undefined) throw new Error('The tool did not load.');
      return loaded.applyChange(call, mutations);
    },
    check: async () => {
      await ready();
      // No code, no checks: an empty list would read as a clean result.
      if (loaded === null) throw new Error('The checks did not load.');
      return (await loaded.check?.()) ?? [];
    },
  };
}
