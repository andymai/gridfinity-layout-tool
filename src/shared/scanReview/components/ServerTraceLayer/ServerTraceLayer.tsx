import { useId } from 'react';
import type { Point } from '@/shared/scanTrace';
import type { SharpenState } from '../../useServerSharpen';

interface ServerTraceLayerProps {
  /** The canvas's size: the layer draws in its pixels, as the scan overlay does. */
  readonly width: number;
  readonly height: number;
  readonly state: SharpenState;
  /** The two marks of a tape that an AI trace read, while the reader is asked about them. */
  readonly marks?: readonly [Point, Point] | null;
}

/**
 * Over the photo: a faint band crosses it while the AI trace works, and the
 * marks of a tape show while the reader is asked about them.
 */
export function ServerTraceLayer({ width, height, state, marks }: ServerTraceLayerProps) {
  const id = useId();
  if (state.stage === 'starting') return <WaitingSweep id={id} width={width} height={height} />;
  return marks ? <TapeMarks width={width} height={height} marks={marks} /> : null;
}

function WaitingSweep({ id, width, height }: { id: string; width: number; height: number }) {
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden motion-reduce:hidden"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}-wait`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0.3" stopColor="white" stopOpacity="0" />
          <stop offset="0.5" stopColor="white" stopOpacity="0.22" />
          <stop offset="0.7" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect
        width={width}
        height={height}
        fill={`url(#${id}-wait)`}
        className="motion-safe:animate-trace-wait"
        style={{ transformBox: 'fill-box' }}
      />
    </svg>
  );
}

/** The stretch of a tape that the AI read: a line between its two marks, with a dot on each. */
function TapeMarks({
  width,
  height,
  marks: [a, b],
}: {
  readonly width: number;
  readonly height: number;
  readonly marks: readonly [Point, Point];
}) {
  const dot = Math.max(width, height) * 0.012;
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden
      data-testid="ai-scale-marks"
    >
      {/* A dark line under the bright one, so it reads on a yellow tape and on a steel rule. */}
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke="black"
        strokeOpacity={0.55}
        strokeWidth={6}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        className="stroke-success"
        strokeWidth={3}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {[a, b].map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={dot}
          className="fill-success"
          stroke="black"
          strokeOpacity={0.55}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
