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
  /** Name the reference over its outline; off while the reader marks a new one. */
  readonly labelled?: boolean;
}

const defaultBadgeRadius = (image: ImageDataLike): number =>
  Math.max(image.width, image.height) * 0.025;

/** A label's width in ems: wide scripts take a full em a character, the rest about 0.6. */
function labelEms(text: string): number {
  let ems = 0;
  for (let i = 0; i < text.length; i++) ems += text.charCodeAt(i) >= 0x2e80 ? 1 : 0.6;
  return ems;
}

/** The middle of an outline's highest edge, in image pixels: corner order says nothing about which edge is on top. */
function labelSpot(points: readonly Point[]): Point {
  let best: Point | null = null;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!best || middle.y < best.y) best = middle;
  }
  return best ?? { x: 0, y: 0 };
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
  labelled = true,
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
  // A caller that draws the sheet itself leaves `sheet` out, but its sheet still gets a name.
  const outline =
    scene.card?.corners ??
    sheet ??
    (scene.reference?.kind === 'paper' ? scene.reference.paper.corners : undefined);
  const labelAt = labelled && outline ? labelSpot(outline) : null;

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
          frame={image}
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
  frame,
  text,
}: {
  readonly at: Point;
  readonly radius: number;
  readonly frame: { readonly width: number; readonly height: number };
  readonly text: string;
}) {
  const size = radius * 1.1;
  const height = size * 1.6;
  const width = size * (labelEms(text) + 1.2);
  // An outline at the top of the photo takes its name just inside its top edge instead.
  const above = at.y - height * 0.7;
  const middle = above - height / 2 < 0 ? at.y + height * 0.7 : above;
  const x = Math.min(Math.max(at.x, width / 2), frame.width - width / 2);
  return (
    <g aria-hidden="true">
      <rect
        x={x - width / 2}
        y={middle - height / 2}
        width={width}
        height={height}
        rx={height / 2}
        className="fill-success"
      />
      <text
        x={x}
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
