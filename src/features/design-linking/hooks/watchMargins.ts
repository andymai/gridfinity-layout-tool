import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { isRealLayoutId } from '@/core/constants';
import { useLayoutStore, useToastStore } from '@/core/store';
import type { DesignId, Layout, LayoutId } from '@/core/types';
import type { TFunction } from '@/i18n';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { getCollabMode } from '@/shared/hooks/useCollabMode';
import { isAutomatic } from '../domain/automaticEdit';
import { marginWants, movedDesigns } from '../domain/marginWants';
import type { MarginWants } from '../domain/marginWants';
import { followMargin } from './followMargin';

const QUIET_MS = 100;
/** Past the designer's autosave delay, which is what a design usually waits for. */
const RETRY_MS = 1000;
const MAX_RETRIES = 5;

function withoutWaiting(
  followed: MarginWants,
  wanted: MarginWants,
  waiting: readonly DesignId[]
): MarginWants {
  const next = new Map(wanted);
  for (const id of waiting) next.set(id, followed.get(id) ?? []);
  return next;
}

export { usedInAnotherLayout } from './designUsers';

/** The first edit of the open layout, which came before this module's own subscription. */
export interface FirstEdit {
  readonly layoutId: LayoutId | null;
  readonly before: Layout;
}

type LayoutState = ReturnType<typeof useLayoutStore.getState>;

const isOwnEdit = ({ lastEditSource, activeLayoutId }: LayoutState): boolean =>
  lastEditSource === 'local' && isRealLayoutId(activeLayoutId) && !getCollabMode().isCollaborative;

/**
 * Follows the person's own edits only. A layout that opens or arrives from elsewhere is taken as it
 * is, or each tab and device would write the same designs, and opening an old layout would change
 * its designs.
 */
export function watchMargins(translate: () => TFunction, first: FirstEdit | null): () => void {
  let followed: MarginWants | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let retries = 0;
  let round = 0;

  const schedule = (ms: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), ms);
  };
  const reset = (): void => {
    round += 1;
    followed = null;
    clearTimeout(timer);
  };

  function tell(copied: readonly string[]): void {
    if (copied.length === 0) return;
    const t = translate();
    useToastStore.getState().addToast({
      message:
        copied.length === 1
          ? t('designLinking.toast.marginCopied', { name: copied[0] })
          : t('designLinking.toast.marginCopiedSeveral'),
      type: 'info',
      duration: 6000,
    });
  }

  async function run(): Promise<void> {
    const { activeLayoutId, layout } = useLayoutStore.getState();
    if (running || followed === null || activeLayoutId === null) return;
    const before = followed;
    const wanted = marginWants(layout);
    if (movedDesigns(before, wanted).length === 0) {
      followed = wanted;
      return;
    }
    running = true;
    const started = round;
    let waiting: readonly DesignId[] = movedDesigns(before, wanted);
    try {
      const outcome = await followMargin(before, wanted, activeLayoutId, (name) =>
        translate()('designLinking.marginCopyName', { name })
      );
      waiting = outcome.waiting;
      tell(outcome.copied);
      if (outcome.tooWide) {
        useToastStore.getState().addToast({
          message: translate()('designLinking.toast.marginTooWide', {
            max: DESIGNER_CONSTRAINTS.MAX_OVERHANG,
          }),
          type: 'info',
          duration: 6000,
        });
      }
    } catch (error) {
      captureException(error instanceof Error ? error : new Error(String(error)), {
        source: 'design_margin',
      });
    } finally {
      running = false;
    }
    if (started === round) {
      const gaveUp = waiting.length > 0 && retries >= MAX_RETRIES;
      if (gaveUp) {
        useToastStore.getState().addToast({
          message: translate()('designLinking.toast.designUpdateFailed'),
          type: 'error',
        });
      }
      followed = gaveUp ? wanted : withoutWaiting(before, wanted, waiting);
      retries = waiting.length > 0 && !gaveUp ? retries + 1 : 0;
    }
    // An edit made during this run found it busy.
    schedule(retries > 0 ? RETRY_MS : QUIET_MS);
  }

  const stop = useLayoutStore.subscribe((state, previous) => {
    const switched = state.activeLayoutId !== previous.activeLayoutId;
    if (!switched && state.layout === previous.layout) return;
    if (switched || !isOwnEdit(state)) {
      reset();
      return;
    }
    if (state.plateLoads !== previous.plateLoads || isAutomatic()) {
      // With no edit still to follow, this layout is what the next edit starts from.
      if (followed && movedDesigns(followed, marginWants(previous.layout)).length === 0) reset();
      return;
    }
    followed ??= marginWants(previous.layout);
    retries = 0;
    schedule(QUIET_MS);
  });
  const now = useLayoutStore.getState();
  if (first !== null && now.activeLayoutId === first.layoutId && isOwnEdit(now)) {
    followed = marginWants(first.before);
    schedule(QUIET_MS);
  }
  return () => {
    stop();
    reset();
  };
}
