import { Suspense, useEffect, useRef } from 'react';
import { STAGING_ID } from '@/core/constants';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import type { LayoutStripTab } from '@/core/store/settings.types';
import { Badge, Tabs } from '@/design-system';
import { Staging } from '@/features/staging/components/Staging';
import { useTranslation } from '@/i18n';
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

  const tabs = (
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
  );

  if (tab === 'designs' && !draggingBin) {
    return (
      <Suspense fallback={<div className="flex-shrink-0 border-t border-stroke px-4">{tabs}</div>}>
        <DesignsTray tabs={tabs} />
      </Suspense>
    );
  }
  return <Staging tabs={tabs} />;
}
