import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { OutlineRing } from '@/shared/utils/cutoutOutline';
import { getRotatedBounds } from '../geometryCore';
import type { ParsedCutoutSpec } from '../svgImport/types';
import { landingNeighbours, landingTools, planScanLanding } from './scanLanding';
import { drawnPockets, maskFloorPaths, type DrawnPocket } from './scanLandingDrawing';

interface ScanLandingPreviewProps {
  /** The outlines of one scan, at their real size. */
  readonly specs: readonly ParsedCutoutSpec[];
}

/** Room around the floor in the drawing, as a share of its longer side. */
const MARGIN = 0.04;

const ringPoints = (ring: OutlineRing): string => ring.map(([x, y]) => `${x},${y}`).join(' ');

export function ScanLandingPreview({ specs }: ScanLandingPreviewProps) {
  const t = useTranslation();
  const { readoutValue, symbol, mmTitle } = useMeasureUnit();
  const { params, halfGridMode, target } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      halfGridMode: s.ui.halfGridMode,
      target: s.ui.cutoutTarget,
    }))
  );
  const beside = landingNeighbours(params, target);
  const landing = useMemo(
    () => planScanLanding(params, specs, { grow: true, halfGridMode, beside }),
    [params, specs, halfGridMode, beside]
  );
  const tools = landingTools(landing.cutouts);
  const { board } = landing;

  // A scan that the bin cannot hold hangs past the floor, and the drawing shows that too.
  let minX = 0;
  let minY = 0;
  let maxX = board.width;
  let maxY = board.depth;
  for (const cutout of landing.cutouts) {
    const b = getRotatedBounds(cutout);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  const pad = Math.max(maxX - minX, maxY - minY) * MARGIN;
  const view = {
    x: minX - pad,
    y: minY - pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
  };
  const labelSize = Math.max(view.width, view.height) / 16;
  const before = beside.filter((cutout) => cutout.hidden !== true);
  const floor = isPartialMask(board.mask)
    ? maskFloorPaths(board.mask, board.width, board.depth)
    : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium text-content">
        {t('binDesigner.cutouts.scanImport.landing.title')}
      </p>
      <div className="flex items-center justify-center rounded-md border border-stroke-subtle bg-surface-elevated p-3">
        <svg
          role="img"
          aria-label={t('binDesigner.cutouts.scanImport.landing.boardAlt')}
          viewBox={`${view.x} ${-(view.y + view.height)} ${view.width} ${view.height}`}
          className="max-h-56 w-full"
          data-drawing=""
        >
          {/* The floor's frame has its origin at the bottom left, and an SVG at the top left. */}
          <g transform="scale(1 -1)">
            {floor ? (
              <g data-floor="custom">
                <path d={floor.fill} className="fill-surface" shapeRendering="crispEdges" />
                <path
                  d={floor.edge}
                  fill="none"
                  className="stroke-stroke"
                  strokeWidth={1.5}
                  strokeLinecap="square"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ) : (
              <rect
                width={board.width}
                height={board.depth}
                rx={2}
                className="fill-surface stroke-stroke"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {before.flatMap((cutout) =>
              drawnPockets(cutout, params.meshAssets).map((pocket) => (
                <PocketShape key={pocket.key} pocket={pocket} fresh={false} />
              ))
            )}
            {landing.cutouts.flatMap((cutout) =>
              drawnPockets(cutout, params.meshAssets).map((pocket) => (
                <PocketShape key={pocket.key} pocket={pocket} fresh />
              ))
            )}
          </g>
          {tools.length > 1 &&
            tools.map((tool, index) => {
              const b = getRotatedBounds(tool);
              return (
                <text
                  key={tool.id}
                  x={(b.minX + b.maxX) / 2}
                  y={-(b.minY + b.maxY) / 2}
                  fontSize={labelSize}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-content font-semibold"
                  aria-hidden
                >
                  {index + 1}
                </text>
              );
            })}
        </svg>
      </div>
      <ol className="flex flex-col gap-1.5">
        {tools.map((tool, index) => {
          const long = Math.max(tool.width, tool.depth);
          const short = Math.min(tool.width, tool.depth);
          return (
            <li
              key={tool.id}
              className="flex items-center gap-2 text-sm text-content"
              title={mmTitle(long, short)}
            >
              {tools.length > 1 && (
                <span
                  aria-hidden
                  className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-muted px-1 text-label font-semibold text-content"
                >
                  {index + 1}
                </span>
              )}
              <span className="tabular-nums">
                {t('binDesigner.cutouts.scanImport.resultSize', {
                  width: readoutValue(long),
                  depth: readoutValue(short),
                  unit: symbol,
                })}
              </span>
            </li>
          );
        })}
      </ol>
      <p
        className={cn(
          'rounded-md px-3 py-2 text-sm',
          landing.fits
            ? 'bg-surface-elevated text-content-secondary'
            : 'border border-warning bg-warning-muted text-content'
        )}
        data-bin={!landing.fits ? 'crowded' : landing.size ? 'grows' : 'fits'}
      >
        {!landing.fits
          ? t('binDesigner.cutoutEditor.growBinUnavailable')
          : landing.size
            ? t('binDesigner.cutouts.scanImport.landing.grows', {
                fromWidth: params.width,
                fromDepth: params.depth,
                width: landing.size.width,
                depth: landing.size.depth,
              })
            : t('binDesigner.cutouts.scanImport.landing.fits', {
                width: params.width,
                depth: params.depth,
              })}
      </p>
    </div>
  );
}

function PocketShape({ pocket, fresh }: { readonly pocket: DrawnPocket; readonly fresh: boolean }) {
  return (
    <g data-cutout={fresh ? 'new' : 'old'}>
      {pocket.rings.map((ring) => (
        <polygon
          key={ringPoints(ring.slice(0, 3))}
          points={ringPoints(ring)}
          className={
            fresh ? 'fill-accent/25 stroke-accent' : 'fill-content/10 stroke-content-tertiary'
          }
          strokeWidth={fresh ? 1.5 : 1}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {pocket.holes.map((hole) => (
        <polygon
          key={ringPoints(hole.slice(0, 3))}
          points={ringPoints(hole)}
          className="fill-surface stroke-stroke"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}
