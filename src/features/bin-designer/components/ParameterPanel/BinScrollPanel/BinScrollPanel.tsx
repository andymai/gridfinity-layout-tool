/**
 * The bin designer's single-scroll panel: collapsible groups read down the
 * part the way it is built: Shape, then Top (rim and lid), Interior
 * (inside), Base (underneath), Text, Appearance. The sibling
 * BinPanelShell shows the same groups as rail pages; a persisted toggle picks
 * between them.
 *
 * Groups own their collapse state so a help deep-link can force the owning group
 * open before the dispatcher scrolls and pulses its target.
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { SidePanel } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useToolPanelFit } from '@/shared/hooks/useToolPanelFit';
import { HELP_JUMP_EVENT_PREFIX, type HelpJumpEventDetail } from '@/shared/help/helpJumpDispatcher';
import { useDesignerStore } from '@/features/bin-designer/store';

import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { SetDefaultFooter } from '@/features/bin-designer/components/panel/SetDefaultFooter';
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
import {
  DESIGNER_HELP_SURFACES,
  groupForControl,
  redirectRetiredJump,
} from '@/features/bin-designer/settingsManifest';

export interface BinScrollPanelProps {
  /** docked = desktop frame (resizable, collapsible); plain = fill the parent. */
  readonly frame: 'docked' | 'plain';
  /** Pinned at the very top: the search field + view-toggle row. */
  readonly searchBar?: ReactNode;
  /** Scrolls at the top of the list: community card + variant section. */
  readonly header?: ReactNode;
  /** Wraps the editable groups (VariantLock); searchBar/header/footer/dock stay outside. */
  readonly wrapContent?: (node: ReactNode) => ReactNode;
  /** Last thing in the scroll, below the groups: the attribution footer. */
  readonly footer?: ReactNode;
  /** Pinned below the scroll: the user dock. */
  readonly dock?: ReactNode;
}

export function BinScrollPanel({
  frame,
  searchBar,
  header,
  wrapContent,
  footer,
  dock,
}: BinScrollPanelProps) {
  const t = useTranslation();
  const fit = useToolPanelFit();
  const modified = useDesignerStore(useShallow((s) => modifiedGroups(s.params)));

  const [open, setOpen] = useState<Record<PanelGroup, boolean>>({
    shape: true,
    top: true,
    interior: true,
    base: true,
    text: true,
    appearance: true,
  });
  const openGroup = useCallback((group: PanelGroup) => {
    setOpen((prev) => (prev[group] ? prev : { ...prev, [group]: true }));
  }, []);
  const setGroup = useCallback(
    (group: PanelGroup, next: boolean) => setOpen((prev) => ({ ...prev, [group]: next })),
    []
  );

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<HelpJumpEventDetail>).detail;
      const group = detail.controlId ? groupForControl(detail.controlId) : undefined;
      if (group) openGroup(group);
      if (detail.controlId) redirectRetiredJump(detail.controlId);
    };
    for (const surface of DESIGNER_HELP_SURFACES) {
      window.addEventListener(`${HELP_JUMP_EVENT_PREFIX}${surface}`, handler);
    }
    return () => {
      for (const surface of DESIGNER_HELP_SURFACES) {
        window.removeEventListener(`${HELP_JUMP_EVENT_PREFIX}${surface}`, handler);
      }
    };
  }, [openGroup]);

  const modifiedLabel = t('binDesigner.group.modified');
  const markIf = (isModified: boolean): string | undefined =>
    isModified ? modifiedLabel : undefined;

  const groups = (
    <>
      <StickyGroupHeader
        variant="band"
        title={t('binDesigner.group.shape')}
        docsSection="binShape"
        expanded={open.shape}
        onExpandedChange={(next) => setGroup('shape', next)}
        modifiedLabel={markIf(modified.shape)}
      >
        <ShapeGroup />
      </StickyGroupHeader>

      <StickyGroupHeader
        variant="band"
        title={t('binDesigner.group.top')}
        docsSection="binLid"
        expanded={open.top}
        onExpandedChange={(next) => setGroup('top', next)}
        modifiedLabel={markIf(modified.top)}
      >
        <TopGroup />
      </StickyGroupHeader>

      <StickyGroupHeader
        variant="band"
        title={t('binDesigner.group.interior')}
        docsSection="binInterior"
        expanded={open.interior}
        onExpandedChange={(next) => setGroup('interior', next)}
        modifiedLabel={markIf(modified.interior)}
      >
        <InteriorGroup />
      </StickyGroupHeader>

      <StickyGroupHeader
        variant="band"
        title={t('binDesigner.group.base')}
        docsSection="binBase"
        expanded={open.base}
        onExpandedChange={(next) => setGroup('base', next)}
        modifiedLabel={markIf(modified.base)}
      >
        <BaseGroup />
      </StickyGroupHeader>

      <StickyGroupHeader
        variant="band"
        title={t('binDesigner.group.text')}
        docsSection="binText"
        expanded={open.text}
        onExpandedChange={(next) => setGroup('text', next)}
        modifiedLabel={markIf(modified.text)}
      >
        <TextGroup />
      </StickyGroupHeader>

      <StickyGroupHeader
        variant="band"
        title={t('binDesigner.group.appearance')}
        docsSection="binAppearance"
        expanded={open.appearance}
        onExpandedChange={(next) => setGroup('appearance', next)}
        modifiedLabel={markIf(modified.appearance)}
      >
        <AppearanceGroup />
      </StickyGroupHeader>

      <SetDefaultFooter />
    </>
  );

  const column = (
    <div className="flex h-full min-h-0 flex-col">
      {searchBar}
      {/* `relative` is the containing block for the `sr-only` (position:absolute)
          toggle inputs the sections render; without it their block is the
          viewport and their static position deep in the list extends the
          document, letting the page scroll into blank space below the panel.
          The stable gutter keeps the width fixed when the scrollbar comes and
          goes: the shape grid sizes itself to that width, and a width change
          that toggles the scrollbar would resize it again on each frame. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto scrollbar-thin [scrollbar-gutter:stable]">
        {header}
        {wrapContent ? wrapContent(groups) : groups}
        {footer}
      </div>
      {dock}
    </div>
  );

  if (frame === 'plain') return column;

  return (
    <SidePanel.Root
      side="left"
      minWidth={280}
      maxWidth={480}
      widthCap={fit.widthCap}
      defaultWidth={320}
      persistKey="gridfinity-designer-panel"
      labels={{
        collapse: t('binDesigner.panel.collapse'),
        expand: t('binDesigner.panel.expand'),
        resize: t('binDesigner.panel.resize'),
      }}
      railTitle={t('binDesigner.panel.railTitle')}
      yielded={fit.yielded}
    >
      {column}
    </SidePanel.Root>
  );
}
