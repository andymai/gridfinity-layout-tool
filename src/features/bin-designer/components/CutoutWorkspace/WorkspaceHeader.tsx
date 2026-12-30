/**
 * Header bar for the cutout workspace.
 *
 * Shows title, undo/redo, cursor coords on the left.
 * Context-sensitive actions in the center (alignment, distribute, duplicate, delete, etc.).
 * Zoom controls and Done button on the right.
 */

import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { groupDepth } from '@/features/bin-designer/utils/cutoutHierarchy';
import type { Cutout, GroupOp, ReorderDirection } from '@/features/bin-designer/types';
import { useCutoutSelection, useDesignerStore } from '@/features/bin-designer/store';
import { CursorReadout, type CursorReadoutProps } from './CursorReadout';
import { GroupBreadcrumb } from './GroupBreadcrumb';
import { groupDisplayNames } from '../panel/CutoutsSection/toolSets/toolSetName';
import { Button, Checkbox, cn, IconButton, Input } from '@/design-system';
import {
  AlignCenterHorizontalIcon,
  AlignCenterVerticalIcon,
  AlignEndHorizontalIcon,
  AlignEndVerticalIcon,
  AlignHorizontalDistributeCenterIcon,
  AlignStartHorizontalIcon,
  AlignStartVerticalIcon,
  AlignVerticalDistributeCenterIcon,
  Icon,
  ScanToolIcon,
  TrashIcon,
} from '@/design-system/Icon';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { useTranslation } from '@/i18n';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/ConfirmDialog';
import {
  distributeHorizontally,
  distributeVertically,
  centerInBin,
  type CenterAxis,
} from '../panel/CutoutsSection/geometry';
import {
  expandSelectionToGroups,
  toArrangeUnits,
} from '@/features/bin-designer/components/panel/CutoutsSection/cutoutGroups';
import {
  alignSelection,
  distributeSelection,
  type AlignMode,
  type DistributeAxis,
} from '../panel/CutoutsSection/geometryAlign';
import { autoArrangeCutouts } from '../panel/CutoutsSection/autoArrange';
import { PathfinderControls } from '../panel/CutoutsSection/PathfinderControls';
import { canGroupSelection } from '../panel/CutoutsSection/pathfinderHelpers';
import { TransformControls } from '../panel/CutoutsSection/TransformControls';
import { ArrangeControls } from '../panel/CutoutsSection/ArrangeControls';

/**
 * Centering is against the BIN, not against the rest of the selection, so
 * these draw the bin outline, which the align icons in the same toolbar lack.
 * The shape sits off-centre on the axis the action leaves alone, which is the
 * whole distinction between the three.
 */
function CenterInBinIcon({ axis }: { readonly axis: CenterAxis }) {
  const marks = {
    both: { box: { x: 4.5, y: 5.5, w: 5, h: 3 }, vLine: true, hLine: true },
    x: { box: { x: 4.5, y: 7.5, w: 5, h: 3 }, vLine: true, hLine: false },
    y: { box: { x: 7.5, y: 4.5, w: 3, h: 5 }, vLine: false, hLine: true },
  }[axis];
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      <rect x="1" y="1" width="12" height="12" rx="1.5" />
      {marks.vLine && <line x1="7" y1="2" x2="7" y2="12" strokeDasharray="2 1" />}
      {marks.hLine && <line x1="2" y1="7" x2="12" y2="7" strokeDasharray="2 1" />}
      <rect x={marks.box.x} y={marks.box.y} width={marks.box.w} height={marks.box.h} />
    </svg>
  );
}

function DistributeHIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      <line x1="1" y1="1" x2="1" y2="13" />
      <line x1="7" y1="3" x2="7" y2="11" />
      <line x1="13" y1="1" x2="13" y2="13" />
    </svg>
  );
}

function DistributeVIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      <line x1="1" y1="1" x2="13" y2="1" />
      <line x1="3" y1="7" x2="11" y2="7" />
      <line x1="1" y1="13" x2="13" y2="13" />
    </svg>
  );
}

function DuplicateIcon() {
  return (
    <Icon size="xs">
      {ICON_PATHS.duplicate.map((d) => (
        <path key={d} d={d} />
      ))}
    </Icon>
  );
}

function ClearAllIcon() {
  return (
    <Icon size="xs">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />
    </Icon>
  );
}

function AutoArrangePopover({
  onArrange,
}: {
  readonly onArrange: (gap: number, staggered: boolean, turn: boolean) => void;
}) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  const [gap, setGap] = useState(2);
  const [staggered, setStaggered] = useState(false);
  const [turn, setTurn] = useState(true);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div ref={popoverRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        touchTarget={false}
        className="text-label whitespace-nowrap text-content-secondary"
        onClick={() => setOpen(!open)}
        title={t('binDesigner.cutouts.autoArrange')}
      >
        {t('binDesigner.cutouts.autoArrange')}
      </Button>
      {open && (
        <div className="absolute top-full left-0 z-50 mt-1 w-max rounded-lg border border-stroke-subtle bg-surface-elevated p-2 shadow-lg">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-label text-content-tertiary whitespace-nowrap">
                {t('binDesigner.cutouts.gap')}
                <Input
                  type="number"
                  value={gap}
                  onChange={(e) => setGap(Math.max(0, Number(e.target.value)))}
                  min={0}
                  max={20}
                  step={0.5}
                  size="sm"
                  wrapperClassName="w-12"
                />
                mm
              </label>
              <Button
                type="button"
                variant="primary"
                size="sm"
                touchTarget={false}
                className="text-label whitespace-nowrap"
                onClick={() => {
                  onArrange(gap, staggered, turn);
                  setOpen(false);
                }}
              >
                {t('binDesigner.cutouts.autoArrange')}
              </Button>
            </div>
            <Checkbox
              checked={staggered}
              onChange={setStaggered}
              label={t('binDesigner.cutouts.staggered')}
              size="sm"
            />
            <Checkbox
              checked={turn}
              onChange={setTurn}
              label={t('binDesigner.cutouts.turnToFit')}
              size="sm"
            />
          </div>
        </div>
      )}
    </div>
  );
}
function Separator({ className }: { readonly className?: string }) {
  return <div className={cn('mx-1 h-4 w-px bg-stroke-subtle', className)} />;
}
interface WorkspaceHeaderProps {
  readonly zoomPercent: number;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onFitToView: () => void;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  readonly cursor: CursorReadoutProps['cursor'];
  // Context action props
  readonly cutouts: readonly Cutout[];
  readonly selection: ReadonlySet<string>;
  readonly binWidth: number;
  readonly binDepth: number;
  readonly onUpdateBatch: (updates: ReadonlyMap<string, Partial<Cutout>>) => void;
  /** Delete the current selection. Absent when every selected shape is locked. */
  readonly onDelete?: () => void;
  readonly onDuplicate: () => void;
  readonly onGroup: (ids: readonly string[], op?: GroupOp) => void;
  readonly onUngroup: (ids: readonly string[]) => void;
  readonly onSetGroupOp: (groupId: string, op: GroupOp) => void;
  readonly onReorder: (ids: readonly string[], direction: ReorderDirection) => void;
  readonly onClearAll: () => void;
  readonly disabled?: boolean;
  readonly onShowHelp?: () => void;
  /** Opens the "Scan a tool" dialog; omitted on the lid, which takes no scans. */
  readonly onScanTool?: () => void;
  /** Names the board; the bin's own reads "Cutout editor". */
  readonly title?: string;
  readonly raised?: boolean;
}

export function WorkspaceHeader({
  zoomPercent,
  onZoomIn,
  onZoomOut,
  onFitToView,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  cursor,
  cutouts,
  selection,
  binWidth,
  binDepth,
  onUpdateBatch,
  onDelete,
  onDuplicate,
  onGroup,
  onUngroup,
  onSetGroupOp,
  onReorder,
  onClearAll,
  disabled = false,
  onShowHelp,
  onScanTool,
  title,
  raised = false,
}: WorkspaceHeaderProps) {
  const setCutoutEditorOpen = useDesignerStore((s) => s.setCutoutEditorOpen);
  const t = useTranslation();
  const [clearConfirm, setClearConfirm] = useState(false);

  const handleClearAllClick = useCallback(() => {
    setClearConfirm(true);
  }, []);

  const selectedIds = [...selection];
  const selected = useMemo(() => cutouts.filter((c) => selection.has(c.id)), [cutouts, selection]);
  const hasGroup = selected.some((c) => groupDepth(c) > 0);
  const groupContext = useCutoutSelection((state) => state.groupContext);
  const setGroupContext = useCutoutSelection((state) => state.setGroupContext);
  const typedNames = useDesignerStore((state) => state.params.cutoutGroupNames);
  const toolSets = useDesignerStore((state) => state.params.cutoutToolSets);
  const groupNames = useMemo(
    () => groupDisplayNames(typedNames, toolSets, t),
    [typedNames, toolSets, t]
  );
  const canGroup = canGroupSelection(selectedIds, cutouts, groupContext);

  // Arrange operates on whole groups, so a partially-selected group still moves
  // as one body.
  const arrangeTargets = useMemo(
    () => expandSelectionToGroups(cutouts, selected, groupContext),
    [cutouts, selected, groupContext]
  );

  const applyPositions = useCallback(
    (positions: Record<string, Partial<Pick<Cutout, 'x' | 'y' | 'rotation'>>>) => {
      const updates = new Map<string, Partial<Cutout>>(Object.entries(positions));
      if (updates.size > 0) onUpdateBatch(updates);
    },
    [onUpdateBatch]
  );

  const handleAlign = useCallback(
    (mode: AlignMode) => {
      const updates = alignSelection(arrangeTargets, mode, groupContext);
      if (updates.size > 0) onUpdateBatch(updates);
    },
    [arrangeTargets, groupContext, onUpdateBatch]
  );

  const handleDistributeH = useCallback(() => {
    applyPositions(distributeHorizontally(arrangeTargets, binWidth, groupContext));
  }, [arrangeTargets, binWidth, groupContext, applyPositions]);

  const handleDistributeV = useCallback(() => {
    applyPositions(distributeVertically(arrangeTargets, binDepth, groupContext));
  }, [arrangeTargets, binDepth, groupContext, applyPositions]);

  const handleSpaceCenters = useCallback(
    (axis: DistributeAxis) => {
      const updates = distributeSelection(arrangeTargets, axis, groupContext);
      if (updates.size > 0) onUpdateBatch(updates);
    },
    [arrangeTargets, groupContext, onUpdateBatch]
  );

  const handleCenterInBin = useCallback(
    (axis: CenterAxis) => {
      applyPositions(centerInBin(arrangeTargets, binWidth, binDepth, axis, groupContext));
    },
    [arrangeTargets, binWidth, binDepth, groupContext, applyPositions]
  );

  const handleAutoArrange = useCallback(
    (gap: number, staggered: boolean, turn: boolean) => {
      applyPositions(
        autoArrangeCutouts(
          arrangeTargets,
          { binWidth, binDepth, gap, staggered, turn },
          groupContext
        )
      );
    },
    [arrangeTargets, binWidth, binDepth, groupContext, applyPositions]
  );
  const iconBtn = (
    onClick: () => void,
    title: string,
    icon: React.ReactNode,
    isDisabled = false
  ) => (
    <IconButton
      type="button"
      size="sm"
      touchTarget={false}
      className="size-5.5 text-content-tertiary"
      onClick={onClick}
      title={title}
      aria-label={title}
      disabled={isDisabled || disabled}
    >
      {icon}
    </IconButton>
  );

  const textBtn = (onClick: () => void, label: string) => (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      touchTarget={false}
      className="text-label whitespace-nowrap text-content-secondary"
      onClick={onClick}
      disabled={disabled}
    >
      {label}
    </Button>
  );

  const inGroup = groupContext.length > 0;
  const barBtn = (
    onClick: () => void,
    label: string,
    icon: React.ReactNode,
    danger = false,
    isDisabled = false
  ) => (
    <Button
      type="button"
      variant={danger ? 'danger' : 'ghost'}
      size="sm"
      touchTarget={false}
      className={cn(
        'text-label whitespace-nowrap',
        danger ? 'text-red-400 bg-transparent hover:bg-red-500/10' : 'text-content-secondary'
      )}
      onClick={onClick}
      disabled={isDisabled || disabled}
      aria-label={label}
      title={label}
    >
      <span className={inGroup ? '@4xl:hidden' : '@min-[45rem]:hidden'}>{icon}</span>
      <span className={inGroup ? 'hidden @4xl:inline' : 'hidden @min-[45rem]:inline'}>{label}</span>
    </Button>
  );

  const renderMainRowActions = () => {
    const clearAll = barBtn(
      handleClearAllClick,
      t('binDesigner.cutouts.clearAll'),
      <ClearAllIcon />,
      true
    );
    if (selection.size === 0) {
      return <div className="flex items-center gap-0.5">{cutouts.length > 0 && clearAll}</div>;
    }
    if (selection.size === 1) {
      return (
        <div className="flex items-center gap-0.5">
          {barBtn(onDuplicate, t('common.duplicate'), <DuplicateIcon />)}
          {barBtn(() => onDelete?.(), t('common.delete'), <TrashIcon size="xs" />, true, !onDelete)}
          {cutouts.length > 1 && <Separator />}
          {cutouts.length > 1 && clearAll}
        </div>
      );
    }
    return (
      <div className="flex items-center gap-0.5">
        <span className="text-label text-content-tertiary whitespace-nowrap">
          {t('binDesigner.cutoutEditor.selectedCount', { count: selection.size })}
        </span>
        <Separator />
        {clearAll}
      </div>
    );
  };

  const renderMultiSelectToolbar = () => {
    if (selection.size < 2) return null;
    const tooFewToSpace = toArrangeUnits(arrangeTargets, groupContext).length < 3;
    // Half of a 1920 px window is a 960 px editor. The narrow buttons and
    // dividers keep the toolbar on one row there, with Group and with Ungroup.
    const divider = <Separator className="mx-0.5" />;
    return (
      <div
        role="toolbar"
        aria-label={t('binDesigner.cutoutEditor.multiSelectToolbar')}
        className="flex flex-wrap items-center gap-x-0.5 gap-y-1 border-t border-stroke-subtle px-3 py-1"
      >
        {iconBtn(
          () => handleAlign('left'),
          t('binDesigner.cutouts.alignLeft'),
          <AlignStartVerticalIcon size="xs" />
        )}
        {iconBtn(
          () => handleAlign('centerX'),
          t('binDesigner.cutouts.alignCenterH'),
          <AlignCenterVerticalIcon size="xs" />
        )}
        {iconBtn(
          () => handleAlign('right'),
          t('binDesigner.cutouts.alignRight'),
          <AlignEndVerticalIcon size="xs" />
        )}
        {iconBtn(
          () => handleAlign('top'),
          t('binDesigner.cutouts.alignTop'),
          <AlignStartHorizontalIcon size="xs" />
        )}
        {iconBtn(
          () => handleAlign('middleY'),
          t('binDesigner.cutouts.alignCenterV'),
          <AlignCenterHorizontalIcon size="xs" />
        )}
        {iconBtn(
          () => handleAlign('bottom'),
          t('binDesigner.cutouts.alignBottom'),
          <AlignEndHorizontalIcon size="xs" />
        )}
        {divider}
        {iconBtn(
          handleDistributeH,
          t('binDesigner.cutouts.distributeH'),
          <DistributeHIcon />,
          tooFewToSpace
        )}
        {iconBtn(
          handleDistributeV,
          t('binDesigner.cutouts.distributeV'),
          <DistributeVIcon />,
          tooFewToSpace
        )}
        {iconBtn(
          () => handleSpaceCenters('horizontal'),
          t('binDesigner.cutouts.spaceCentersH'),
          <AlignHorizontalDistributeCenterIcon size="xs" />,
          tooFewToSpace
        )}
        {iconBtn(
          () => handleSpaceCenters('vertical'),
          t('binDesigner.cutouts.spaceCentersV'),
          <AlignVerticalDistributeCenterIcon size="xs" />,
          tooFewToSpace
        )}
        {divider}
        <TransformControls
          selectedIds={selectedIds}
          cutouts={cutouts}
          binWidth={binWidth}
          binDepth={binDepth}
          onUpdateBatch={onUpdateBatch}
          disabled={disabled}
        />
        {divider}
        <PathfinderControls
          selectedIds={selectedIds}
          cutouts={cutouts}
          onGroup={onGroup}
          onSetGroupOp={onSetGroupOp}
          disabled={disabled}
          compact
        />
        {divider}
        <ArrangeControls selectedIds={selectedIds} onReorder={onReorder} disabled={disabled} />
        <div className="mx-0.5 h-4 flex-1 border-l border-stroke-subtle" />
        {/* Three icons, not a text button plus two: the row has no width for
            the text. These and the text actions are one unit each, so a
            narrow editor wraps neither of them in the middle. */}
        <div className="flex items-center gap-0.5">
          {iconBtn(
            () => handleCenterInBin('both'),
            t('binDesigner.cutouts.centerInBin'),
            <CenterInBinIcon axis="both" />
          )}
          {iconBtn(
            () => handleCenterInBin('x'),
            t('binDesigner.cutouts.centerH'),
            <CenterInBinIcon axis="x" />
          )}
          {iconBtn(
            () => handleCenterInBin('y'),
            t('binDesigner.cutouts.centerV'),
            <CenterInBinIcon axis="y" />
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <AutoArrangePopover onArrange={handleAutoArrange} />
          {textBtn(onDuplicate, t('common.duplicate'))}
          {canGroup && textBtn(() => onGroup(selectedIds), t('binDesigner.cutouts.group'))}
          {hasGroup && textBtn(() => onUngroup(selectedIds), t('binDesigner.cutouts.ungroup'))}
        </div>
      </div>
    );
  };

  return (
    <div className="@container flex flex-col border-b border-stroke-subtle bg-surface-secondary">
      <div className="flex h-10 items-center justify-between px-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-[9999] truncate text-sm font-medium text-content">
            {title ?? t('binDesigner.cutoutEditor.title')}
          </span>

          <GroupBreadcrumb
            cutouts={cutouts}
            groupNames={groupNames}
            context={groupContext}
            onNavigate={setGroupContext}
          />

          <div className="flex flex-shrink-0 items-center gap-0.5">
            <IconButton
              type="button"
              size="sm"
              touchTarget={false}
              className="text-content-secondary"
              onClick={onUndo}
              disabled={!canUndo}
              title={t('binDesigner.cutoutEditor.undo')}
              aria-label={t('binDesigner.cutoutEditor.undo')}
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 14L4 9l5-5" />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 9h10.5a5.5 5.5 0 0 1 0 11H12"
                />
              </svg>
            </IconButton>
            <IconButton
              type="button"
              size="sm"
              touchTarget={false}
              className="text-content-secondary"
              onClick={onRedo}
              disabled={!canRedo}
              title={t('binDesigner.cutoutEditor.redo')}
              aria-label={t('binDesigner.cutoutEditor.redo')}
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 14l5-5-5-5" />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M20 9H9.5a5.5 5.5 0 0 0 0 11H12"
                />
              </svg>
            </IconButton>
          </div>

          <CursorReadout cursor={cursor} />
        </div>

        <div className="flex items-center justify-center flex-1 mx-3">{renderMainRowActions()}</div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {onScanTool && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              touchTarget={false}
              className="whitespace-nowrap"
              leftIcon={<ScanToolIcon size="xs" />}
              onClick={onScanTool}
              disabled={disabled}
              aria-label={t('binDesigner.cutouts.scanImport.title')}
              title={t('binDesigner.cutouts.scanImport.title')}
            >
              <span className="hidden @4xl:inline">
                {t('binDesigner.cutouts.scanImport.title')}
              </span>
            </Button>
          )}
          <div className="flex items-center gap-0.5 rounded border border-stroke-subtle bg-surface-elevated">
            <IconButton
              type="button"
              size="sm"
              touchTarget={false}
              className="text-content-secondary"
              onClick={onZoomOut}
              title={t('binDesigner.cutoutEditor.zoomOut')}
              aria-label={t('binDesigner.cutoutEditor.zoomOut')}
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
              </svg>
            </IconButton>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              touchTarget={false}
              className="min-w-[3.5rem] px-1 text-label text-content-secondary tabular-nums"
              onClick={onFitToView}
              title={t('binDesigner.cutoutEditor.fitToView')}
              aria-label={t('binDesigner.cutoutEditor.fitToView')}
            >
              {zoomPercent}%
            </Button>
            <IconButton
              type="button"
              size="sm"
              touchTarget={false}
              className="text-content-secondary"
              onClick={onZoomIn}
              title={t('binDesigner.cutoutEditor.zoomIn')}
              aria-label={t('binDesigner.cutoutEditor.zoomIn')}
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
            </IconButton>
          </div>

          {onShowHelp && (
            <IconButton
              type="button"
              size="sm"
              touchTarget={false}
              className="text-content-tertiary"
              onClick={onShowHelp}
              title={t('binDesigner.cutoutEditor.showHelp')}
              aria-label={t('binDesigner.cutoutEditor.showHelp')}
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <circle cx="12" cy="12" r="10" />
                <path strokeLinecap="round" d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </IconButton>
          )}

          <Button
            type="button"
            variant="primary"
            size="sm"
            touchTarget={false}
            className="px-4 font-semibold"
            onClick={() => setCutoutEditorOpen(false)}
          >
            {t('binDesigner.cutoutEditor.done')}
          </Button>
        </div>

        <ConfirmDialog
          isOpen={clearConfirm}
          title={t(
            raised
              ? 'binDesigner.raisedShapes.clearAllTitle'
              : 'binDesigner.cutouts.clearAllConfirmTitle'
          )}
          message={
            raised
              ? t('binDesigner.raisedShapes.clearAllMessage', { count: cutouts.length })
              : t('binDesigner.cutouts.clearAllConfirmMessage', { count: cutouts.length })
          }
          confirmText={t('binDesigner.cutouts.clearAll')}
          destructive
          onConfirm={onClearAll}
          onCancel={() => setClearConfirm(false)}
        />
      </div>
      {renderMultiSelectToolbar()}
    </div>
  );
}
