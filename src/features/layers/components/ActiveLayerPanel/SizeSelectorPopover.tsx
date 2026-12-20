import { useEffect, useRef, useState, type RefObject } from 'react';
import { Button, Popover } from '@/design-system';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { useTranslation } from '@/i18n';
import { SubHeader } from '@/shared/components/PanelText';
import { SQUARE_SIZES, RECTANGLE_SIZES } from '../../paintSizes';
import { SlantedRowControls } from '../SlantedRowControls';

interface SizeSelectorPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  isOpen: boolean;
  onClose: () => void;
  paintSize: { width: number; depth: number } | null;
  onSelectSize: (w: number, d: number) => void;
  onShiftClickSize: (w: number, d: number) => void;
}

function SizeButton({
  w,
  d,
  isActive,
  onClick,
}: {
  w: number;
  d: number;
  isActive: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  const t = useTranslation();
  const previewWidth = w * 4;
  const previewHeight = d * 4;

  return (
    <Button
      variant="ghost"
      onClick={onClick}
      touchTarget={false}
      className={`flex flex-col items-center justify-end gap-1 h-[52px] p-1.5 rounded-lg border font-normal transition-colors ${
        isActive
          ? 'bg-accent/20 border-accent/40 ring-1 ring-accent/50 hover:bg-accent/20'
          : 'border-transparent hover:bg-surface-hover hover:border-stroke-subtle'
      }`}
      data-size-active={isActive || undefined}
      aria-label={t('layers.paintSizeAriaLabel', {
        action: isActive ? t('layers.deselect') : t('layers.select'),
        width: w,
        depth: d,
      })}
      title={t('layers.paintSizeTitle', { width: w, depth: d })}
    >
      <div
        className="rounded-[2px]"
        style={{
          width: previewWidth,
          height: previewHeight,
          backgroundColor: isActive ? 'var(--color-accent)' : 'var(--text-tertiary)',
        }}
      />
      <span
        className={`text-micro leading-none ${isActive ? 'text-accent font-medium' : 'text-content-tertiary'}`}
      >
        {w}×{d}
      </span>
    </Button>
  );
}

const showsTall = (size: { width: number; depth: number } | null): boolean | null =>
  size === null || size.width === size.depth ? null : size.width > size.depth;

export function SizeSelectorPopover({
  anchorRef,
  isOpen,
  onClose,
  paintSize,
  onSelectSize,
  onShiftClickSize,
}: SizeSelectorPopoverProps) {
  const t = useTranslation();
  const [rotated, setRotated] = useState(() => showsTall(paintSize) ?? false);
  const [wasOpen, setWasOpen] = useState(isOpen);
  const content = useRef<HTMLDivElement>(null);

  // Open on the orientation that shows a loaded rectangle, so focus can start on it.
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    const tall = showsTall(paintSize);
    if (isOpen && tall !== null) setRotated(tall);
  }

  // The popover renders at the end of the page, so Tab from the anchor never reaches it.
  useEffect(() => {
    if (!isOpen) return;
    const root = content.current;
    const start =
      root?.querySelector<HTMLElement>('[data-size-active]') ??
      root?.querySelector<HTMLElement>('button');
    start?.focus({ preventScroll: true });
  }, [isOpen]);

  const close = () => {
    const hadFocus = content.current?.contains(document.activeElement) ?? false;
    onClose();
    if (hadFocus) anchorRef.current?.focus();
  };

  const isPaintActive = (w: number, d: number) => paintSize?.width === w && paintSize.depth === d;

  const getRectDims = (w: number, d: number) => (rotated ? { w: d, d: w } : { w, d });

  const handleSizeClick = (w: number, d: number, e: React.MouseEvent) => {
    if (e.shiftKey) {
      onShiftClickSize(w, d);
      // Keep popover open for stash operations
    } else {
      onSelectSize(w, d);
      close();
    }
  };

  return (
    <Popover
      anchorRef={anchorRef}
      isOpen={isOpen}
      onClose={close}
      className="w-[264px]"
      aria-label={t('layers.sizeSelector')}
    >
      <div ref={content}>
        {/* Header reinforces the brush identity */}
        <div className="flex items-center gap-1.5 px-3 pt-3 pb-0.5 text-label font-semibold uppercase tracking-wider text-content-secondary">
          <svg
            className="w-3.5 h-3.5 text-accent"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            {ICON_PATHS.brush.map((d) => (
              <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
            ))}
          </svg>
          {t('layers.sizeSelector')}
        </div>

        {/* Squares section */}
        <div className="px-3 pt-1">
          <SubHeader className="mb-1.5">{t('layers.squares')}</SubHeader>
          <div className="grid grid-cols-6 gap-1">
            {SQUARE_SIZES.map((size) => (
              <SizeButton
                key={`${size}×${size}`}
                w={size}
                d={size}
                isActive={isPaintActive(size, size)}
                onClick={(e) => handleSizeClick(size, size, e)}
              />
            ))}
          </div>
        </div>

        {/* Rectangles section */}
        <div className="px-3 pb-3">
          <div className="flex items-center justify-between mt-3 mb-1.5">
            <SubHeader>{t('layers.rectangles')}</SubHeader>
            <Button
              variant="ghost"
              size="sm"
              touchTarget={false}
              onClick={() => setRotated(!rotated)}
              className="text-label text-content-tertiary hover:text-content flex items-center gap-1 transition-colors rounded px-1.5 py-0.5 hover:bg-surface-hover"
              title={rotated ? t('layers.showingTall') : t('layers.showingWide')}
              aria-label={rotated ? t('layers.switchToWide') : t('layers.switchToTall')}
            >
              <svg
                className="w-3 h-3"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              {rotated ? t('layers.tall') : t('layers.wide')}
            </Button>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {RECTANGLE_SIZES.map(({ w, d }) => {
              const dims = getRectDims(w, d);
              return (
                <SizeButton
                  key={`${w}×${d}`}
                  w={dims.w}
                  d={dims.d}
                  isActive={isPaintActive(dims.w, dims.d)}
                  onClick={(e) => handleSizeClick(dims.w, dims.d, e)}
                />
              );
            })}
          </div>
        </div>

        <div className="px-3 pb-3">
          <SlantedRowControls />
        </div>

        {/* Help text footer */}
        <div className="px-3 py-2 border-t border-stroke-subtle bg-surface/50 rounded-b-xl">
          <p className="text-micro text-content-tertiary leading-relaxed">
            {t('layers.binPaletteInstruction')}{' '}
            <span className="text-content-disabled">{t('layers.binPaletteHint')}</span>
          </p>
        </div>
      </div>
    </Popover>
  );
}
