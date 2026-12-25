/**
 * The designer panel's rail view: a vertical icon rail of the scroll view's
 * groups beside one page per group.
 *
 * Each page keeps its own scroll position (panels stay mounted), the active
 * page persists across sessions, and help-jump deep links open the owning
 * group through the settings manifest before the dispatcher scrolls to the
 * target control.
 *
 * The 'selection' rail slot is a disabled placeholder until the contextual
 * selection page ships.
 */

import { useCallback, useLayoutEffect, type ReactNode } from 'react';
import { Tabs, Tooltip, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { useDesignerStore } from '@/features/bin-designer/store';
import { usePointedSettings } from '@/shared/hooks/usePointedSettings';
import type { DesignerCategory } from '@/features/bin-designer/types';
import type { PanelGroup } from '@/features/bin-designer/components/ParameterPanel/groupModified';
import { PANEL_GROUPS } from '@/features/bin-designer/components/ParameterPanel/panelGroups';
import {
  DesignerPanelFrame,
  type DesignerPanelFrameKind,
} from '@/features/bin-designer/components/ParameterPanel/DesignerPanelFrame';
import { useDesignerHelpJump } from '@/features/bin-designer/components/ParameterPanel/useDesignerHelpJump';
import { loadLastCategory, saveLastCategory } from './railPrefsStorage';

function CategoryIcon({ paths }: { readonly paths: readonly string[] }) {
  return (
    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      {paths.map((d) => (
        <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
      ))}
    </svg>
  );
}

export interface BinPanelShellProps {
  /** A plain frame also turns the rail horizontal, for the narrow shells. */
  readonly frame: DesignerPanelFrameKind;
  /** Pinned at the very top, above the header: the control search bar. */
  readonly searchBar?: ReactNode;
  /** Pinned above the rail: community card, variant section. */
  readonly header?: ReactNode;
  /** Page content per category. */
  readonly pages: Readonly<Record<PanelGroup, ReactNode>>;
  /** Rendered at the bottom of every page's scroll region. */
  readonly pageFooter?: ReactNode;
  /** Wraps the page region (e.g. VariantLock); the rail stays outside it. */
  readonly wrapPages?: (pages: ReactNode) => ReactNode;
  /** Rail tooltip per category, shown after the category name. */
  readonly summaries?: Partial<Record<PanelGroup, string>>;
  /** Categories holding a non-default value, marked with a dot on the rail. */
  readonly modified?: Partial<Record<PanelGroup, boolean>>;
  /** Categories needing attention (e.g. the bin no longer fits the bed). */
  readonly warnings?: Partial<Record<PanelGroup, boolean>>;
  /** Pinned below everything, outside the scroll (user dock). */
  readonly dock?: ReactNode;
}

export function BinPanelShell({
  frame,
  searchBar,
  header,
  pages,
  pageFooter,
  wrapPages,
  summaries,
  modified,
  warnings,
  dock,
}: BinPanelShellProps) {
  const t = useTranslation();
  const activeCategory = useDesignerStore((s) => s.ui.activeCategory ?? 'shape');
  const setActiveCategory = useDesignerStore((s) => s.setActiveCategory);

  // Hydrate the last-used category once, before first paint.
  useLayoutEffect(() => {
    const saved = loadLastCategory();
    if (saved) setActiveCategory(saved);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- mount-only hydration
  }, []);

  const handleChange = useCallback(
    (id: DesignerCategory) => {
      setActiveCategory(id);
      saveLastCategory(id);
    },
    [setActiveCategory]
  );

  useDesignerHelpJump(handleChange);

  const vertical = frame === 'docked';

  const tabs = [
    {
      id: 'selection' as DesignerCategory,
      label: <CategoryIcon paths={ICON_PATHS.pointer} />,
      'aria-label': t('binDesigner.category.selection'),
      disabled: true,
    },
    ...PANEL_GROUPS.map(({ id, labelKey, iconPaths }) => {
      const label = t(labelKey);
      const summary = summaries?.[id];
      return {
        id: id,
        label: (
          <Tooltip
            content={summary ? `${label} · ${summary}` : label}
            placement={vertical ? 'right' : 'bottom'}
          >
            <span className="relative inline-flex">
              <CategoryIcon paths={iconPaths} />
              {warnings?.[id] ? (
                <span
                  aria-hidden="true"
                  data-testid="rail-warning-dot"
                  className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-warning"
                />
              ) : (
                modified?.[id] && (
                  <span
                    aria-hidden="true"
                    data-testid="rail-modified-dot"
                    className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-accent"
                  />
                )
              )}
            </span>
          </Tooltip>
        ),
        'aria-label': label,
      };
    }),
  ];

  const pageRegion = (
    <div className="relative h-full">
      {/* The stable gutter keeps the page width fixed when the scrollbar comes
          and goes, or the shape grid, sized to that width, resizes each frame. */}
      {PANEL_GROUPS.map(({ id }) => (
        <Tabs.Panel
          key={id}
          tabId={id}
          activeTab={activeCategory}
          keepMounted
          className="relative h-full overflow-y-auto scrollbar-thin [scrollbar-gutter:stable]"
        >
          {pages[id]}
          {pageFooter}
        </Tabs.Panel>
      ))}
    </div>
  );

  const body = (
    <Tabs.Root>
      <div className={cn('flex min-h-0 flex-1', vertical ? 'flex-row' : 'flex-col')}>
        <Tabs.List
          tabs={tabs}
          activeTab={activeCategory}
          onChange={handleChange}
          aria-label={t('binDesigner.category.rail')}
          orientation={vertical ? 'vertical' : 'horizontal'}
          visual={vertical ? 'iconRail' : 'pill'}
          className={cn(
            'flex-shrink-0',
            vertical
              ? 'border-r border-stroke-subtle'
              : 'justify-center gap-1 border-b border-stroke-subtle px-2 py-1'
          )}
        />
        <div className="min-h-0 min-w-0 flex-1">
          {wrapPages ? wrapPages(pageRegion) : pageRegion}
        </div>
      </div>
    </Tabs.Root>
  );

  const lightParts = usePointedSettings(useDesignerStore((s) => s.setPointedSettings));
  const column = (
    <div className="flex h-full min-h-0 flex-col" {...lightParts}>
      {searchBar}
      {header}
      {body}
      {dock}
    </div>
  );

  return <DesignerPanelFrame frame={frame}>{column}</DesignerPanelFrame>;
}
