import { STAGING_ID } from '@/core/constants';
import { useInteractionStore, useLayoutStore, useSelectionStore } from '@/core/store';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useResponsive } from '@/shared/hooks';
import { getPlacementErrorMessage } from '@/shared/utils/validation';
import { usePlacementActions } from '../../../hooks/usePlacementActions';
import { checkGhost, restsOnLastDrop } from '../../../utils/placement';

function TurnIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <path d="M11 3a5 5 0 1 0 1.5 4" />
      <path d="M11 1v3h-3" />
    </svg>
  );
}

const footprintText = ({ width, depth }: { readonly width: number; readonly depth: number }) =>
  `${width}×${depth}`;

/** What placement mode does next, and the buttons that touch needs in place of keys. */
export function PlacementBar() {
  const t = useTranslation();
  const placement = useInteractionStore((s) => s.placement);
  const layout = useLayoutStore((s) => s.layout);
  const activeLayerId = useSelectionStore((s) => s.activeLayerId);
  const { isTouchDevice } = useResponsive();
  const actions = usePlacementActions();
  if (placement === null) return null;

  // A touch laptop has a fine primary pointer, but a touch press on the layer only moves the ghost.
  const touch = isTouchDevice || window.matchMedia('(any-pointer: coarse)').matches;
  const { request, placedIds } = placement;
  const name = request.name || t('binDesigner.placeInLayout.defaultName');
  const check = checkGhost(placement, layout, activeLayerId);
  const placed = new Set(
    placedIds.filter((id) => layout.bins.some((b) => b.id === id && b.layerId !== STAGING_ID))
  ).size;
  const waiting =
    placed === 0 &&
    layout.bins.some((b) => b.id === request.stashedBinId && b.layerId === STAGING_ID);
  const link = placement.drag === true ? placement.link : undefined;
  const linkBin = link && layout.bins.find((b) => b.id === link.binId);
  const error =
    linkBin && !link.fits
      ? t('grid.placement.linkMismatch', {
          name,
          size: footprintText(placement.ghost),
          binSize: footprintText(linkBin),
        })
      : link?.fits === true || check.valid || restsOnLastDrop(placement, layout)
        ? null
        : getPlacementErrorMessage(t, check.reason, check.blockingInfo);
  const hint =
    error ??
    (link?.fits === true
      ? t('grid.placement.linkHint', { name })
      : placement.drag === true
        ? t('grid.placement.dragHint')
        : isTouchDevice
          ? t('grid.placement.touchHint')
          : waiting
            ? t('grid.placement.clickHintWaiting')
            : t('grid.placement.clickHint'));

  return (
    <div
      data-placement-bar
      role="toolbar"
      aria-label={t('grid.placement.placing', { name })}
      className="flex shrink-0 items-center gap-3 border-b border-stroke-subtle bg-surface-elevated py-2 pl-4 pr-3 motion-safe:animate-fade-in"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-content">
          {t('grid.placement.placing', { name })}
        </span>
        <span
          role="status"
          className={cn('text-xs', error === null ? 'text-content-secondary' : 'text-error')}
        >
          {hint}
        </span>
      </div>
      {placed > 0 && (
        <span className="shrink-0 rounded-full bg-surface-hover px-2 py-0.5 text-xs text-content-secondary">
          {t('grid.placement.placedCount', { count: placed })}
        </span>
      )}
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<TurnIcon />}
          touchTarget={touch}
          aria-keyshortcuts="R"
          onClick={actions.turn}
        >
          {t('grid.placement.rotate')}
        </Button>
        {touch && (
          <Button
            variant="primary"
            size="sm"
            touchTarget
            disabled={!check.valid}
            onClick={() => actions.drop(undefined, 'next')}
          >
            {t('grid.placement.place')}
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          touchTarget={touch}
          aria-keyshortcuts="Escape"
          onClick={actions.finish}
        >
          {t('common.done')}
        </Button>
      </div>
    </div>
  );
}
