import { useCallback, useEffect, useRef, type FocusEvent } from 'react';
import { STAGING_ID } from '@/core/constants';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import type { LayoutStripTab } from '@/core/store/settings.types';
import type { BinId } from '@/core/types';
import { Badge, Button, Tabs } from '@/design-system';
import { Staging } from '@/features/staging/components/Staging';
import { useTranslation } from '@/i18n';
import { BackgroundMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { onRevealBin, revealBin } from '@/shared/events/revealBin';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

const DesignsTray = lazyWithRetry(() =>
  import('@/features/design-linking/components/DesignsTray').then(namedExport('DesignsTray'))
);

/**
 * The strip under the grid: the stash, or the designs that a layout can hold.
 * It opens on the tab it last showed.
 */
export function LayoutStrip() {
  const t = useTranslation();
  const saved = useSettingsStore((s) => s.settings.lastLayoutStripTab);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const layoutId = useLayoutStore((s) => s.activeLayoutId);
  const stashCount = useLayoutStore(
    (s) => s.layout.bins.filter((bin) => bin.layerId === STAGING_ID).length
  );
  // A bin dragged off the grid needs the stash as its drop target.
  const draggingBin = useInteractionStore((s) => s.interaction?.type === 'drag');
  const tab: LayoutStripTab = saved === 'designs' ? 'designs' : 'stash';

  // A bin that lands in the stash shows it. Another layout's stash is not a landing.
  const seen = useRef({ layoutId, stashCount });
  useEffect(() => {
    const landed = seen.current.layoutId === layoutId && stashCount > seen.current.stashCount;
    seen.current = { layoutId, stashCount };
    if (landed && tab !== 'stash') updateSetting('lastLayoutStripTab', 'stash');
  }, [layoutId, stashCount, tab, updateSetting]);

  // Find reveals a stashed bin through the stash, which the Designs tab unmounts.
  const revealing = useRef<BinId | null>(null);
  useEffect(
    () =>
      onRevealBin('stash', (id) => {
        if (useSettingsStore.getState().settings.lastLayoutStripTab !== 'designs') return;
        const { bins } = useLayoutStore.getState().layout;
        if (!bins.some((bin) => bin.id === id && bin.layerId === STAGING_ID)) return;
        revealing.current = id;
        updateSetting('lastLayoutStripTab', 'stash');
      }),
    [updateSetting]
  );
  // The stash registers its own listener first: a child's effects run before this one.
  useEffect(() => {
    const id = revealing.current;
    if (tab !== 'stash' || id === null) return;
    revealing.current = null;
    revealBin(id, 'stash');
  }, [tab]);

  // Each panel holds its own copy of the tabs. When a change removes the copy
  // that had focus, the copy that mounts takes it.
  const tabsHadFocus = useRef(false);
  const takeFocus = useCallback((node: HTMLDivElement | null) => {
    if (node === null || !tabsHadFocus.current) return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    node.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, []);
  const noteBlur = (e: FocusEvent<HTMLDivElement>) => {
    const copy = e.currentTarget;
    if (e.relatedTarget !== null) {
      tabsHadFocus.current = copy.contains(e.relatedTarget);
      return;
    }
    // No new target: a removed tab, or a press on nothing that takes focus.
    const left = e.target;
    queueMicrotask(() => {
      if (left.isConnected && !copy.contains(document.activeElement)) tabsHadFocus.current = false;
    });
  };

  const tabs = (
    <div
      ref={takeFocus}
      className="contents"
      onFocus={() => {
        tabsHadFocus.current = true;
      }}
      onBlur={noteBlur}
    >
      <Tabs.List
        tabs={[
          {
            id: 'stash',
            label: t('staging.stash'),
            badge: stashCount > 0 ? <Badge>{stashCount}</Badge> : undefined,
          },
          { id: 'designs', label: t('designLinking.tray.tab') },
        ]}
        activeTab={tab}
        onChange={(next: LayoutStripTab) => updateSetting('lastLayoutStripTab', next)}
        aria-label={t('designLinking.tray.stripLabel')}
        className="border-b-0"
      />
    </div>
  );

  if (tab === 'designs' && !draggingBin) {
    return (
      <BackgroundMountBoundary
        mountName="DesignsTray"
        loading={<div className="flex-shrink-0 border-t border-stroke px-4">{tabs}</div>}
        fallback={
          <section className="flex-shrink-0 border-t border-stroke bg-surface-secondary">
            <div className="px-4">{tabs}</div>
            <div
              className="flex items-center gap-3 px-4 pb-3 pt-2 text-xs text-content-tertiary"
              role="alert"
            >
              <span>{t('designLinking.tray.loadFailed')}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => reloadApp('designs_tray_chunk_load')}
              >
                {t('pwaUpdate.reload')}
              </Button>
            </div>
          </section>
        }
      >
        <DesignsTray tabs={tabs} />
      </BackgroundMountBoundary>
    );
  }
  return <Staging tabs={tabs} />;
}
