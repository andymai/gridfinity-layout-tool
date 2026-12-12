import { useMemo } from 'react';
import { useTranslation } from '@/i18n';
import { groupForControl } from '@/features/bin-designer/settingsManifest';
import type { PanelGroup } from '@/features/bin-designer/components/ParameterPanel/groupModified';
import { PANEL_GROUPS } from '@/features/bin-designer/components/ParameterPanel/panelGroups';
import { DESIGNER_CONTROL_SEARCH, DESIGNER_OPTION_RECORDS } from './designerControlRegistry';
import {
  isDesignerControlAvailable,
  isDesignerOptionAvailable,
  type ControlAvailabilityContext,
} from './controlAvailability';
import { matchRecords, type HighlightRange, type SearchableRecord } from './matcher';

export interface DesignerSearchResult {
  id: string;
  /** The section marker the selection jumps to. */
  controlId: string;
  /** A finer marker inside that section to land on once it is open. */
  target?: string;
  label: string;
  /** Parent section title, shown as a breadcrumb on sub-option results. */
  breadcrumb?: string;
  category: PanelGroup;
  categoryLabel: string;
  /** Label ranges to highlight (search results only). */
  highlight: readonly HighlightRange[];
  kind: 'section' | 'option';
}

interface ResultMeta {
  kind: 'section' | 'option';
  controlId: string;
  target?: string;
  category: PanelGroup;
  categoryLabel: string;
  breadcrumb?: string;
}

const CATEGORY_ORDER = new Map(PANEL_GROUPS.map((g, i) => [g.id, i]));
const CATEGORY_LABEL_KEY = new Map(PANEL_GROUPS.map((g) => [g.id, g.labelKey]));
const TITLE_KEY_OF_SECTION = new Map(DESIGNER_CONTROL_SEARCH.map((s) => [s.controlId, s.titleKey]));

const toResult = (r: {
  id: string;
  label: string;
  meta: ResultMeta;
  highlight?: readonly HighlightRange[];
}): DesignerSearchResult => ({
  id: r.id,
  controlId: r.meta.controlId,
  target: r.meta.target,
  label: r.label,
  breadcrumb: r.meta.breadcrumb,
  category: r.meta.category,
  categoryLabel: r.meta.categoryLabel,
  highlight: r.highlight ?? [],
  kind: r.meta.kind,
});

/**
 * Filters the designer's search index by a free-text query. An empty query
 * returns the SECTION records ordered by category (the browse view). A non-empty
 * query runs the ranked matcher over both sections and their finer sub-options,
 * returning breadcrumbed, highlighted results. Records whose section is not
 * mounted for the current params/view are always excluded so a jump never
 * dead-ends.
 */
export function useDesignerSettingsSearch(
  query: string,
  ctx: ControlAvailabilityContext
): DesignerSearchResult[] {
  const t = useTranslation();

  return useMemo(() => {
    const categoryLabel = (category: PanelGroup): string => {
      const key = CATEGORY_LABEL_KEY.get(category);
      return key ? t(key) : category;
    };

    // Section records (always in play; the browse view uses only these).
    const sections = DESIGNER_CONTROL_SEARCH.filter((s) =>
      isDesignerControlAvailable(s.controlId, ctx)
    ).flatMap((s): SearchableRecord<ResultMeta>[] => {
      const category = groupForControl(s.controlId);
      if (!category) return [];
      return [
        {
          id: s.controlId,
          label: t(s.titleKey),
          keywords: t(s.keywordsKey).split('|'),
          meta: {
            kind: 'section',
            controlId: s.controlId,
            category,
            categoryLabel: categoryLabel(category),
          },
        },
      ];
    });

    if (!query.trim()) {
      return [...sections]
        .sort(
          (a, b) =>
            (CATEGORY_ORDER.get(a.meta.category) ?? 0) -
              (CATEGORY_ORDER.get(b.meta.category) ?? 0) || a.label.localeCompare(b.label)
        )
        .map(toResult);
    }

    // Finer sub-options join the sections only once the user is searching.
    const options = DESIGNER_OPTION_RECORDS.filter(
      (o) =>
        isDesignerOptionAvailable(o.section, ctx) &&
        (o.target === undefined || isDesignerControlAvailable(o.target, ctx))
    ).flatMap((o): SearchableRecord<ResultMeta>[] => {
      const category = groupForControl(o.section);
      const titleKey = TITLE_KEY_OF_SECTION.get(o.section);
      if (!category) return [];
      return [
        {
          id: o.id,
          label: t(o.labelKey),
          keywords: o.keywords,
          meta: {
            kind: 'option',
            controlId: o.section,
            target: o.target,
            category,
            categoryLabel: categoryLabel(category),
            breadcrumb: titleKey ? t(titleKey) : undefined,
          },
        },
      ];
    });

    return matchRecords(query, [...sections, ...options]).map(toResult);
  }, [query, ctx, t]);
}
