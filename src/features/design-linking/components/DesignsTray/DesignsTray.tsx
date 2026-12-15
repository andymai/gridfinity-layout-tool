import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useBinExampleGalleryStore } from '@/core/store/binExampleGallery';
import type { DesignId } from '@/core/types';
import {
  Badge,
  Button,
  Card,
  cn,
  focusRing,
  IconButton,
  Menu,
  SearchInput,
  Spinner,
} from '@/design-system';
import { LayoutGridIcon, MoreHorizontalIcon, PlusIcon, SearchIcon } from '@/design-system/Icon';
import { useInteractionStore } from '@/core/store/interaction';
import { startTrayPlacement } from '@/features/bin-designer';
import { takeTraySearchFocus } from '@/features/design-linking/hooks/traySearchFocus';
import { useTranslation } from '@/i18n';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { loadPlaceable, useTrayCardDrag } from '../../hooks/useTrayCardDrag';
import { useTrayDesigns, type TrayDesign } from '../../hooks/useTrayDesigns';

export interface DesignsTrayProps {
  /** The strip's tabs, which head the tray. */
  readonly tabs: ReactNode;
}

interface MenuAt {
  readonly id: DesignId;
  readonly x: number;
  readonly y: number;
}

export function DesignsTray({ tabs }: DesignsTrayProps) {
  const t = useTranslation();
  const [query, setQuery] = useState('');
  const { designs, total, failed } = useTrayDesigns(query);
  const searchRef = useRef<HTMLInputElement>(null);
  const loaded = designs !== null || failed;
  useEffect(() => {
    if (loaded && takeTraySearchFocus()) searchRef.current?.focus();
  }, [loaded]);
  const { navigateToDesign } = useDesignerRouting();
  const armNewDesignDraw = useInteractionStore((s) => s.armNewDesignDraw);
  const [menuAt, setMenuAt] = useState<MenuAt | null>(null);

  const { drag, onPointerDown, takeClick } = useTrayCardDrag();

  const place = async (id: DesignId) => {
    const design = await loadPlaceable(id, t);
    if (design !== null) startTrayPlacement(design, t);
  };

  const openCommunity = () => useBinExampleGalleryStore.getState().open('community');

  let body: ReactNode;
  if (failed) {
    body = (
      <p className="px-4 pb-3 text-xs text-content-tertiary">
        {t('designLinking.tray.loadFailed')}
      </p>
    );
  } else if (designs === null) {
    body = (
      <div className="flex h-14 items-center px-4 pb-3">
        <Spinner size="sm" label={t('common.loading')} />
      </div>
    );
  } else if (total === 0) {
    body = (
      <div className="flex items-center gap-3 px-4 pb-3 text-xs text-content-tertiary">
        <span>{t('designLinking.tray.empty')}</span>
        <Button variant="secondary" size="sm" onClick={armNewDesignDraw}>
          {t('binDesigner.newDesign')}
        </Button>
        <Button variant="secondary" size="sm" onClick={openCommunity}>
          {t('designLinking.tray.browseCommunity')}
        </Button>
      </div>
    );
  } else if (designs.length === 0) {
    body = (
      <p className="px-4 pb-3 text-xs text-content-tertiary">
        {t('designLinking.tray.noMatch', { query: query.trim() })}
      </p>
    );
  } else {
    body = (
      <ul className="flex gap-2 overflow-x-auto px-4 pb-3" aria-label={t('designLinking.tray.tab')}>
        <li className="w-32 flex-shrink-0">
          <Card
            as="button"
            interactive
            surface="surface"
            border="default"
            padding="none"
            radius="md"
            onClick={armNewDesignDraw}
            className="flex h-full w-full flex-col items-center justify-center gap-2 p-1.5 text-center text-sm text-content-secondary hover:border-accent hover:text-content"
          >
            <PlusIcon size="md" />
            <span>{t('binDesigner.newDesign')}</span>
          </Card>
        </li>
        {designs.map((design) => (
          <DesignCard
            key={design.id}
            design={design}
            dragging={drag?.id === design.id}
            onPointerDown={(e) => onPointerDown(e, design)}
            onPlace={() => {
              if (!takeClick()) void place(design.id);
            }}
            onMore={(x, y) => setMenuAt({ id: design.id, x, y })}
          />
        ))}
        <li className="w-32 flex-shrink-0">
          <Card
            as="button"
            interactive
            surface="surface"
            border="default"
            padding="none"
            radius="md"
            onClick={openCommunity}
            className="flex h-full w-full flex-col items-center justify-center gap-2 p-1.5 text-center text-sm text-content-secondary hover:border-accent hover:text-content"
          >
            <SearchIcon size="md" />
            <span>{t('designLinking.tray.browseCommunity')}</span>
          </Card>
        </li>
      </ul>
    );
  }

  return (
    <section
      data-designs-tray
      className="flex-shrink-0 border-t border-stroke bg-surface-secondary"
    >
      <div className="flex items-center justify-between gap-3 px-4">
        {tabs}
        {total > 0 && (
          <SearchInput
            ref={searchRef}
            value={query}
            onValueChange={setQuery}
            placeholder={t('binDesigner.searchDesignsAriaLabel')}
            aria-label={t('binDesigner.searchDesignsAriaLabel')}
            clearLabel={t('layouts.clearSearch')}
            size="sm"
            className="w-48"
          />
        )}
      </div>
      {body}
      <Menu.Root
        open={menuAt !== null}
        onClose={() => setMenuAt(null)}
        position={menuAt ?? { x: 0, y: 0 }}
        align="end"
      >
        <Menu.Item onClick={() => menuAt && navigateToDesign(menuAt.id)}>
          {t('designLinking.tray.openInDesigner')}
        </Menu.Item>
      </Menu.Root>
      {drag !== null &&
        !drag.overGrid &&
        createPortal(
          <div
            data-tray-drag-chip
            aria-hidden="true"
            className="pointer-events-none fixed z-[70] rounded-md border border-accent bg-surface-elevated px-2 py-1 text-xs text-content shadow-lg"
            style={{ left: drag.x + 12, top: drag.y + 12 }}
          >
            {drag.name}
          </div>,
          document.body
        )}
    </section>
  );
}

interface DesignCardProps {
  readonly design: TrayDesign;
  readonly dragging: boolean;
  readonly onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  readonly onPlace: () => void;
  readonly onMore: (x: number, y: number) => void;
}

function DesignCard({ design, dragging, onPointerDown, onPlace, onMore }: DesignCardProps) {
  const t = useTranslation();
  const { isTouchDevice } = useResponsive();
  const noteId = useId();
  const countId = useId();
  const described = [design.inLayout > 0 ? countId : '', design.fits ? '' : noteId]
    .filter(Boolean)
    .join(' ');
  return (
    <li className="relative w-32 flex-shrink-0" data-tray-design={design.id}>
      <Card
        as="button"
        interactive={design.fits}
        surface="surface"
        border="default"
        padding="none"
        radius="md"
        onPointerDown={onPointerDown}
        onClick={() => {
          if (design.fits) onPlace();
        }}
        aria-disabled={!design.fits}
        aria-label={t('designLinking.tray.place', { name: design.name })}
        aria-describedby={described || undefined}
        className={cn(
          'flex h-full w-full touch-pan-x select-none flex-col gap-1 p-1.5 text-left',
          dragging && 'opacity-50',
          design.fits ? 'hover:border-accent' : ['cursor-not-allowed', ...focusRing]
        )}
      >
        <span className="relative flex h-16 w-full items-center justify-center overflow-hidden rounded bg-surface-secondary">
          <span
            className={cn(
              'flex h-full w-full items-center justify-center',
              !design.fits && 'opacity-30'
            )}
          >
            {design.thumbnail ? (
              <img
                src={design.thumbnail}
                alt=""
                draggable={false}
                className="h-full w-full object-contain"
              />
            ) : (
              <LayoutGridIcon size="md" className="text-content-disabled" />
            )}
          </span>
          {!design.fits && (
            <span
              id={noteId}
              className="absolute inset-0 flex items-center justify-center px-2 text-center text-xs text-content-secondary"
            >
              {t('designLinking.tray.tooBig')}
            </span>
          )}
        </span>
        <span
          title={design.name}
          className={cn(
            'truncate pr-6 text-sm',
            design.fits ? 'text-content' : 'text-content-tertiary'
          )}
        >
          {design.name}
        </span>
        <span className="pr-6 text-xs text-content-tertiary tabular-nums">
          {t('designLinking.tray.size', {
            width: design.width,
            depth: design.depth,
            height: design.height,
          })}
        </span>
      </Card>
      {design.inLayout > 0 && (
        <Badge tone="accent" className="pointer-events-none absolute left-2 top-2">
          <span aria-hidden="true">{design.inLayout}</span>
          <span id={countId} className="sr-only">
            {t('designLinking.tray.inLayout', { count: design.inLayout })}
          </span>
        </Badge>
      )}
      <IconButton
        variant="ghost"
        size="sm"
        touchTarget={isTouchDevice}
        className="absolute bottom-1.5 right-1"
        aria-label={t('designLinking.tray.more', { name: design.name })}
        aria-haspopup="menu"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          onMore(rect.right, rect.bottom + 4);
        }}
      >
        <MoreHorizontalIcon size="sm" />
      </IconButton>
    </li>
  );
}
