/**
 * The bin designer's settings as one list: sections read down the part the way
 * it is built: Shape, then Top (rim and lid), Interior (inside), Base
 * (underneath), Text, Appearance. It opens one section at a time or all of them.
 * The sibling BinPanelShell shows the same sections as rail pages; a persisted
 * switch picks between the views.
 *
 * The list owns which sections are open, so a help deep-link can force the owning
 * section open before the dispatcher scrolls and pulses its target.
 */

import type { ComponentType, ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '@/i18n';
import { cn } from '@/design-system/cn';
import type { DocsSection } from '@/shared/constants/docsSections';
import { useDesignerStore } from '@/features/bin-designer/store';
import { usePointedSettings } from '@/shared/hooks/usePointedSettings';

import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { SetDefaultFooter } from '@/features/bin-designer/components/panel/SetDefaultFooter';
import { LockedSection } from '@/features/bin-designer/components/panel/VariantSection/VariantLock';
import {
  modifiedGroups,
  type PanelGroup,
} from '@/features/bin-designer/components/ParameterPanel/groupModified';
import {
  ShapeGroup,
  TopGroup,
  InteriorGroup,
  BaseGroup,
  TextGroup,
  AppearanceGroup,
} from '@/features/bin-designer/components/ParameterPanel/groups';
import { DesignerPanelFrame, type DesignerPanelFrameKind } from '../DesignerPanelFrame';
import { PANEL_GROUPS } from '@/features/bin-designer/components/ParameterPanel/panelGroups';
import { useDesignerHelpJump } from '../useDesignerHelpJump';

const SECTIONS: Readonly<
  Record<PanelGroup, { readonly docs: DocsSection; readonly Content: ComponentType }>
> = {
  shape: { docs: 'binShape', Content: ShapeGroup },
  top: { docs: 'binLid', Content: TopGroup },
  interior: { docs: 'binInterior', Content: InteriorGroup },
  base: { docs: 'binBase', Content: BaseGroup },
  text: { docs: 'binText', Content: TextGroup },
  appearance: { docs: 'binAppearance', Content: AppearanceGroup },
};

export interface BinScrollPanelProps {
  readonly frame: DesignerPanelFrameKind;
  /** Opens one section at a time and folds the others. */
  readonly oneAtATime?: boolean;
  /** Pinned at the very top: the search field + view-toggle row. */
  readonly searchBar?: ReactNode;
  /** Scrolls at the top of the list: community card + variant section. */
  readonly header?: ReactNode;
  /** Why the settings can't be edited. Setting it locks what the sections hold. */
  readonly lockNote?: ReactNode;
  /** Last thing in the scroll, below the groups: the attribution footer. */
  readonly footer?: ReactNode;
  /** Pinned below the scroll: the user dock. */
  readonly dock?: ReactNode;
}

export function BinScrollPanel({
  frame,
  oneAtATime = false,
  searchBar,
  header,
  lockNote,
  footer,
  dock,
}: BinScrollPanelProps) {
  const t = useTranslation();
  const modified = useDesignerStore(useShallow((s) => modifiedGroups(s.params)));
  const locked = Boolean(lockNote);

  const [current, setCurrent] = useState<PanelGroup | null>('shape');
  const [folded, setFolded] = useState<ReadonlySet<PanelGroup>>(new Set());
  const setSection = useCallback((id: PanelGroup, open: boolean) => {
    setCurrent((was) => (open ? id : was === id ? null : was));
    setFolded((was) => {
      if (was.has(id) !== open) return was;
      const next = new Set(was);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const openSection = useCallback((id: PanelGroup) => setSection(id, true), [setSection]);
  useDesignerHelpJump(openSection);

  const sections = PANEL_GROUPS.map(({ id, labelKey }, index) => {
    const { docs, Content } = SECTIONS[id];
    return (
      <StickyGroupHeader
        key={id}
        variant="band"
        title={t(labelKey)}
        docsSection={docs}
        place={oneAtATime ? { index, count: PANEL_GROUPS.length } : undefined}
        expanded={oneAtATime ? current === id : !folded.has(id)}
        onExpandedChange={(open) => setSection(id, open)}
        modifiedLabel={modified[id] ? t('binDesigner.group.modified') : undefined}
      >
        <LockedSection locked={locked}>
          <Content />
        </LockedSection>
      </StickyGroupHeader>
    );
  });
  const lightParts = usePointedSettings(useDesignerStore((s) => s.setPointedSettings));
  const column = (
    <div className="flex h-full min-h-0 flex-col" {...lightParts}>
      {searchBar}
      {/* `relative` is the containing block for the `sr-only` (position:absolute)
          toggle inputs the sections render; without it their block is the
          viewport and their static position deep in the list extends the
          document, letting the page scroll into blank space below the panel.
          The stable gutter keeps the width fixed when the scrollbar comes and
          goes: the shape grid sizes itself to that width, and a width change
          that toggles the scrollbar would resize it again on each frame. */}
      <div className="@container-[size]/sections min-h-0 flex-1">
        <div
          className={cn(
            'relative h-full overflow-y-auto scrollbar-thin [scrollbar-gutter:stable]',
            // A section that opens sets its own place, and anchoring would move it again.
            oneAtATime && '[overflow-anchor:none]'
          )}
        >
          {header}
          {lockNote}
          <div>{sections}</div>
          <LockedSection locked={locked}>
            <SetDefaultFooter />
          </LockedSection>
          {footer}
        </div>
      </div>
      {dock}
    </div>
  );

  return <DesignerPanelFrame frame={frame}>{column}</DesignerPanelFrame>;
}
