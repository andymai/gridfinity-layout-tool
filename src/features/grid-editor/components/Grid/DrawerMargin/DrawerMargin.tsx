import { useTranslation } from '@/i18n';
import { useDrawerMarginInsets } from './useDrawerMarginInsets';

/** The whole box without its middle: the outer corners first, then the inner ones. */
const ringAround = (left: number, right: number, top: number, bottom: number): string => {
  const [x, y] = [`calc(100% - ${right}px)`, `calc(100% - ${bottom}px)`];
  const inner = [
    `${left}px ${top}px`,
    `${x} ${top}px`,
    `${x} ${y}`,
    `${left}px ${y}`,
    `${left}px ${top}px`,
  ];
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${inner.join(', ')})`;
};

interface DrawerMarginProps {
  cellSize: number;
  gap: number;
}

/**
 * Read-only representation of the drawer-fit margin (baseplate padding) around
 * the grid. A physical drawer is rarely an exact multiple of the grid
 * unit, so the baseplate carries per-side padding (mm) to fill the leftover;
 * that padding lives on the layout (`baseplateParams`) but the grid — expressed
 * in whole/half units — never showed it. This band draws that margin to scale
 * so users can see the extra space and design an edge bin's overhang to use it.
 *
 * Rendered behind `GridCanvas` inside the grid box: negative insets extend the
 * band outward per side by the padding, and a clip cuts the grid box out of it.
 * The lines between the cells are gaps, so a band behind them would tint them
 * until they vanish. Purely visual and
 * `pointer-events: none` — the band overhangs the row/column axis labels on
 * padded sides, so it must never intercept their clicks. Padding is edited in
 * the Baseplate tab.
 */
export function DrawerMargin({ cellSize, gap }: DrawerMarginProps) {
  const t = useTranslation();
  const { left, right, front, back } = useDrawerMarginInsets(cellSize, gap);

  // Nothing to show without a configured margin — or when the drawer shape
  // subsumes it (padding is functionally stripped for shaped plates; the hook
  // returns all-zero insets in that case).
  if (left + right + front + back <= 0) return null;

  // Screen orientation: +Y (back) is up, -Y (front) is down; -X (left) / +X (right).
  return (
    <div
      className="pointer-events-none rounded-lg border border-dashed border-accent/50 bg-accent/5"
      style={{
        position: 'absolute',
        left: -left,
        right: -right,
        top: -back,
        bottom: -front,
        zIndex: 0,
        clipPath: ringAround(left, right, back, front),
      }}
      aria-label={t('grid.drawerMargin.tooltip')}
    />
  );
}
