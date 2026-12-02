import { useMemo } from 'react';
import { useTranslation } from '@/i18n';
import {
  interiorSeed,
  type ImageDataLike,
  type Point,
  type SceneShape,
  type SceneTrace,
} from '@/shared/scanTrace';
import { useOutlineMorph } from './useOutlineMorph';

interface ScanOverlayProps {
  readonly image: ImageDataLike;
  readonly scene: SceneTrace;
  /** The tools to draw, in the order the list numbers them. */
  readonly shapes: readonly SceneShape[];
  readonly keepHoles: boolean;
  /** The sheet of paper that sized the scan, in image pixels, where the caller draws none itself. */
  readonly sheet?: readonly Point[];
  /** Badge size in image pixels; by default a share of the photo, so it reads the same at any resolution. */
  readonly badgeRadius?: number;
  /** Whose trace the tools are; a change moves the outlines from one trace to the other. */
  readonly side?: string;
}

const defaultBadgeRadius = (image: ImageDataLike): number =>
  Math.max(image.width, image.height) * 0.025;

/** A label's width in ems: wide scripts take a full em a character, the rest about 0.6. */
function labelEms(text: string): number {
  let ems = 0;
  for (let i = 0; i < text.length; i++) ems += text.charCodeAt(i) >= 0x2e80 ? 1 : 0.6;
  return ems;
}

/** Above the middle of an outline's top edge, in image pixels. */
function labelSpot(points: readonly Point[]): Point {
  const top = Math.min(...points.map((p) => p.y));
  const xs = points.map((p) => p.x);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: top };
}

const ring = (points: readonly Point[]): string =>
  `M ${points.map((p) => `${p.x} ${p.y}`).join(' L ')} Z`;

export function ScanOverlay({
  image,
  scene,
  shapes,
  keepHoles,
  sheet,
  badgeRadius,
  side,
}: ScanOverlayProps) {
  const t = useTranslation();
  const moving = useOutlineMorph(shapes, side);
  // Each badge sits where the tool is widest, so it never lands off the tool.
  const badges = useMemo(
    () =>
      shapes.length > 1
        ? shapes.map((shape) => {
            const holes = keepHoles ? (shape.holes ?? []).map((h) => h.imagePoints) : [];
            const at = interiorSeed(shape.imagePoints, image.width, image.height, holes);
            return { x: at.x * image.width, y: at.y * image.height };
          })
        : [],
    [shapes, image, keepHoles]
  );
  const radius = badgeRadius ?? defaultBadgeRadius(image);
  const outline = scene.card?.corners ?? sheet;
  const labelAt = outline ? labelSpot(outline) : null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${image.width} ${image.height}`}
      preserveAspectRatio="none"
      fill="none"
    >
      {scene.card && (
        <polygon
          points={scene.card.corners.map((p) => `${p.x},${p.y}`).join(' ')}
          className="stroke-success"
          strokeWidth={2}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {sheet && (
        <polygon
          points={sheet.map((p) => `${p.x},${p.y}`).join(' ')}
          className="stroke-success"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {scene.grid?.cells.map((cell, i) => (
        <polygon
          key={i}
          points={cell.map((p) => `${p.x},${p.y}`).join(' ')}
          className="stroke-success"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {moving?.map((step, i) => (
        <path
          key={i}
          d={ring(step.points)}
          opacity={step.opacity}
          // Unfilled while it moves: a ring carries no hole, so a fill would cover a kept one.
          className="fill-none stroke-accent"
          strokeWidth={3}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {!moving &&
        shapes.map((shape, i) => (
          <path
            key={i}
            d={[
              shape.imagePoints,
              ...(keepHoles ? (shape.holes ?? []) : []).map((h) => h.imagePoints),
            ]
              .map(ring)
              .join(' ')}
            fillRule="evenodd"
            className="fill-accent/15 stroke-accent"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      {labelAt && (
        <ReferenceLabel
          at={labelAt}
          radius={radius}
          text={t(scene.card ? 'scan.reference.card' : 'scan.reference.sheet')}
        />
      )}
      {!moving &&
        badges.map((at, i) => (
          <g key={i} aria-hidden="true">
            <circle cx={at.x} cy={at.y} r={radius} className="fill-accent" />
            <text
              x={at.x}
              y={at.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={radius * 1.2}
              className="fill-on-accent font-semibold"
            >
              {i + 1}
            </text>
          </g>
        ))}
    </svg>
  );
}

/** A pill in the reference's colour, sitting on the outline's top edge like the tools' badges. */
function ReferenceLabel({
  at,
  radius,
  text,
}: {
  readonly at: Point;
  readonly radius: number;
  readonly text: string;
}) {
  const size = radius * 1.1;
  const height = size * 1.6;
  const width = size * (labelEms(text) + 1.2);
  const middle = at.y - height * 0.7;
  return (
    <g aria-hidden="true">
      <rect
        x={at.x - width / 2}
        y={middle - height / 2}
        width={width}
        height={height}
        rx={height / 2}
        className="fill-success"
      />
      <text
        x={at.x}
        y={middle}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={size}
        className="fill-surface font-semibold"
      >
        {text}
      </text>
    </g>
  );
}
