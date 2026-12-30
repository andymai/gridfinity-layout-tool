/**
 * Floating selection toolbar for multi-selected bins.
 *
 * Shows alignment buttons, category color dots, and bulk action buttons
 * (rotate, match height, expand to fit, move to layer, move to stash,
 * delete) when 2+ bins are selected. Desktop only — visibility controlled
 * by the parent.
 */

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from '@/i18n';
import { IconButton, Select } from '@/design-system';
import type { BinId, CategoryId, LayerId, Category, Layer } from '@/core/types';
import { useLayoutStore } from '@/core/store';
import type { AlignEdge } from '@/shared/utils/alignBins';
import { expandPairIds } from '@/shared/utils/binPairs';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';

interface SelectionToolbarProps {
  readonly selectedBinIds: readonly BinId[];
  /** The element that scrolls the grid. */
  readonly canvasRef: RefObject<HTMLElement | null>;
  readonly onAlign: (edge: AlignEdge) => void;
  readonly onSetCategory: (categoryId: CategoryId) => void;
  readonly onRotateAll: () => void;
  readonly onMatchHeight: () => void;
  readonly onExpandToFit: () => void;
  readonly onMoveToLayer: (targetLayerId: LayerId) => void;
  readonly onMoveToStash: () => void;
  readonly onDeleteAll: () => void;
  readonly categories: readonly Category[];
  readonly otherLayers: readonly Layer[];
}

const TOOLBAR_OFFSET = 44;
const VIEWPORT_PADDING = 8;
const TOOLBAR_WIDTH_ESTIMATE = 590;
/** How far below the top edge of the canvas the first row of bins starts. */
const CANVAS_PADDING = 24;

interface Position {
  readonly top: number;
  readonly left: number;
}

function computePosition(
  selectedBinIds: readonly BinId[],
  canvas: HTMLElement | null
): Position | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;

  for (const id of selectedBinIds) {
    const el = document.querySelector<HTMLElement>(`[data-bin-id="${CSS.escape(id)}"]`);
    if (!el) continue;
    // A bin grows into place around its centre when it is selected, so its
    // rect is still small here. Its offset size is the one it ends up with.
    const rect = el.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    const midY = rect.top + rect.height / 2;
    minX = Math.min(minX, midX - el.offsetWidth / 2);
    maxX = Math.max(maxX, midX + el.offsetWidth / 2);
    minY = Math.min(minY, midY - el.offsetHeight / 2);
  }

  if (minX === Infinity || !canvas) return null;

  // Bins that scroll out of view must not take the toolbar over the header or the stash.
  const canvasRect = canvas.getBoundingClientRect();
  // Only the first row, before any scroll, has it stand over the canvas edge.
  const scrolled = minY < canvasRect.top + CANVAS_PADDING - 1;
  const highest = scrolled ? canvasRect.top : -Infinity;
  const lowest = canvasRect.bottom - TOOLBAR_OFFSET;
  const centerX = (minX + maxX) / 2;
  const halfWidth = TOOLBAR_WIDTH_ESTIMATE / 2;

  return {
    top: Math.max(highest, Math.min(minY - TOOLBAR_OFFSET, lowest)),
    left: Math.max(
      VIEWPORT_PADDING + halfWidth,
      Math.min(centerX, window.innerWidth - VIEWPORT_PADDING - halfWidth)
    ),
  };
}

export function SelectionToolbar({
  selectedBinIds,
  canvasRef,
  onAlign,
  onSetCategory,
  onRotateAll,
  onMatchHeight,
  onExpandToFit,
  onMoveToLayer,
  onMoveToStash,
  onDeleteAll,
  categories,
  otherLayers,
}: SelectionToolbarProps) {
  const t = useTranslation();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const deleteCount = useLayoutStore(
    (state) => expandPairIds(new Set(selectedBinIds), state.layout.bins).size
  );

  const [position, setPosition] = useState<Position | null>(null);

  const measure = useCallback(() => {
    const next = computePosition(selectedBinIds, canvasRef.current);
    setPosition((prev) => (prev?.top === next?.top && prev?.left === next?.left ? prev : next));
  }, [selectedBinIds, canvasRef]);

  // After every commit: a zoom moves the bins and leaves the selection as it is.
  useLayoutEffect(measure);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    // After a zoom the row labels ease to their new width, and that moves the grid.
    if (canvas.firstElementChild) observer.observe(canvas.firstElementChild);
    return () => {
      canvas.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [measure, canvasRef]);

  if (!position) return null;

  const alignButtons: Array<{ edge: AlignEdge; label: string }> = [
    { edge: 'left', label: t('commandPalette.alignLeft') },
    { edge: 'top', label: t('commandPalette.alignTop') },
    { edge: 'bottom', label: t('commandPalette.alignBottom') },
    { edge: 'right', label: t('commandPalette.alignRight') },
  ];

  return (
    <>
      {/* Centred with `translate`, not `transform`: animate-scale-in holds transform: scale(1). */}
      <div
        className="fixed z-50 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-stroke-subtle bg-surface-elevated px-1.5 py-1 shadow-lg animate-scale-in"
        style={{
          top: position.top,
          left: position.left,
        }}
        role="toolbar"
        aria-label={t('selectionToolbar.ariaLabel')}
      >
        {/* Bin count badge */}
        <span className="px-1.5 text-xs font-medium tabular-nums text-content-secondary">
          {selectedBinIds.length}
        </span>

        <Divider />

        {/* Alignment section */}
        {alignButtons.map(({ edge, label }) => (
          <ToolbarButton key={edge} label={label} onClick={() => onAlign(edge)}>
            <AlignIcon edge={edge} />
          </ToolbarButton>
        ))}

        <Divider />

        {/* Category section */}
        {categories.map((cat) => (
          <IconButton
            key={cat.id}
            type="button"
            variant="ghost"
            size="sm"
            touchTarget={false}
            className="h-4 w-4 !min-h-0 !min-w-0 rounded-full border border-stroke-subtle transition-transform hover:scale-125"
            style={{ backgroundColor: cat.color }}
            onClick={() => onSetCategory(cat.id)}
            title={t('selectionToolbar.setCategory', { name: cat.name })}
            aria-label={t('selectionToolbar.setCategory', { name: cat.name })}
          >
            <span aria-hidden="true" />
          </IconButton>
        ))}

        <Divider />

        <ToolbarButton label={t('selectionToolbar.rotateAll')} onClick={onRotateAll}>
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M11 3a5 5 0 1 0 1.5 4" />
            <path d="M11 1v3h-3" />
          </svg>
        </ToolbarButton>

        <ToolbarButton label={t('selectionToolbar.matchHeight')} onClick={onMatchHeight}>
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <line x1="3" y1="2" x2="3" y2="12" />
            <line x1="11" y1="2" x2="11" y2="12" />
            <line x1="1" y1="2" x2="5" y2="2" />
            <line x1="9" y1="2" x2="13" y2="2" />
            <line x1="1" y1="12" x2="5" y2="12" />
            <line x1="9" y1="12" x2="13" y2="12" />
          </svg>
        </ToolbarButton>

        <ToolbarButton label={t('selectionToolbar.expandToFit')} onClick={onExpandToFit}>
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <line x1="1.5" y1="2.5" x2="1.5" y2="11.5" />
            <line x1="12.5" y1="2.5" x2="12.5" y2="11.5" />
            <line x1="4" y1="7" x2="10" y2="7" />
            <path d="M6 5L4 7l2 2M8 5l2 2-2 2" />
          </svg>
        </ToolbarButton>

        {/* Move to layer */}
        {otherLayers.length > 0 && (
          <Select
            size="sm"
            className="h-6 text-label text-content-secondary"
            value=""
            placeholder={t('selectionToolbar.moveToLayer')}
            options={otherLayers.map((layer) => ({ id: layer.id, name: layer.name }))}
            onChange={(e) => {
              if (e.target.value) {
                onMoveToLayer(e.target.value as LayerId);
                e.target.value = '';
              }
            }}
            title={t('selectionToolbar.moveToLayer')}
            aria-label={t('selectionToolbar.moveToLayer')}
          />
        )}

        <ToolbarButton label={t('selectionToolbar.moveToStash')} onClick={onMoveToStash}>
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <rect x="2" y="6" width="10" height="6" rx="1" />
            <path d="M7 2v6M5 6l2 2 2-2" />
          </svg>
        </ToolbarButton>

        <Divider />

        {/* Delete */}
        <ToolbarButton
          label={t('selectionToolbar.deleteAll')}
          onClick={() => setShowDeleteConfirm(true)}
          destructive
        >
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <line x1="3" y1="3" x2="11" y2="11" />
            <line x1="11" y1="3" x2="3" y2="11" />
          </svg>
        </ToolbarButton>
      </div>

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title={t('selectionToolbar.deleteConfirmTitle', { count: deleteCount })}
        message={t('selectionToolbar.deleteConfirmMessage', { count: deleteCount })}
        confirmText={t('selectionToolbar.deleteConfirmButton')}
        destructive
        onConfirm={() => {
          setShowDeleteConfirm(false);
          onDeleteAll();
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </>
  );
}

function Divider() {
  return <div className="mx-1 h-4 w-px bg-stroke-subtle" />;
}

function ToolbarButton({
  label,
  onClick,
  destructive,
  children,
}: {
  label: string;
  onClick: () => void;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <IconButton
      type="button"
      variant={destructive ? 'dangerGhost' : 'ghost'}
      size="sm"
      touchTarget={false}
      className={destructive ? 'p-1.5 text-error' : 'p-1.5'}
      onClick={onClick}
      title={label}
      aria-label={label}
    >
      {children}
    </IconButton>
  );
}

function AlignIcon({ edge }: { edge: AlignEdge }) {
  const props = {
    className: 'h-3.5 w-3.5',
    viewBox: '0 0 14 14',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
  } as const;

  switch (edge) {
    case 'left':
      return (
        <svg {...props}>
          <line x1="2" y1="1" x2="2" y2="13" />
          <line x1="2" y1="4" x2="10" y2="4" />
          <line x1="2" y1="10" x2="7" y2="10" />
        </svg>
      );
    case 'right':
      return (
        <svg {...props}>
          <line x1="12" y1="1" x2="12" y2="13" />
          <line x1="4" y1="4" x2="12" y2="4" />
          <line x1="7" y1="10" x2="12" y2="10" />
        </svg>
      );
    case 'top':
      return (
        <svg {...props}>
          <line x1="1" y1="2" x2="13" y2="2" />
          <line x1="4" y1="2" x2="4" y2="10" />
          <line x1="10" y1="2" x2="10" y2="7" />
        </svg>
      );
    case 'bottom':
      return (
        <svg {...props}>
          <line x1="1" y1="12" x2="13" y2="12" />
          <line x1="4" y1="4" x2="4" y2="12" />
          <line x1="10" y1="7" x2="10" y2="12" />
        </svg>
      );
  }
}
