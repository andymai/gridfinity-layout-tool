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

const ring = (points: readonly Point[]): string =>
  `M ${points.map((p) => `${p.x} ${p.y}`).join(' L ')} Z`;

const WAITING = new Set(['sending', 'starting', 'finding']);

/**
 * The server's trace as it happens, over the photo: a faint band crosses it
 * while the photo goes up and a GPU starts; then the photo dims around the
 * boxes it found, each box settles in, a band sweeps the one being traced, and
 * each outline draws itself as it arrives. It shows only while the server
 * works; the scene takes over after.
 */
export function ServerTraceLayer({ width, height, state, marks }: ServerTraceLayerProps) {
  const id = useId();
  if (WAITING.has(state.stage)) return <WaitingSweep id={id} width={width} height={height} />;
  if (state.stage !== 'found' && state.stage !== 'tracing') {
    return marks ? <TapeMarks width={width} height={height} marks={marks} /> : null;
  }
  const stroke = Math.max(width, height) * 0.003;
  const radius = Math.max(width, height) * 0.01;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      fill="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}-sweep`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="var(--color-accent)" stopOpacity="0" />
          <stop offset="0.5" stopColor="var(--color-accent)" stopOpacity="0.35" />
          <stop offset="1" stopColor="var(--color-accent)" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}-spot`}>
          <rect width={width} height={height} fill="white" />
          {state.boxes.map((box, i) => (
            <rect
              key={i}
              x={box.x0}
              y={box.y0}
              width={box.x1 - box.x0}
              height={box.y1 - box.y0}
              rx={radius}
              fill="black"
            />
          ))}
        </mask>
        {state.boxes.map((box, i) => (
          <clipPath key={i} id={`${id}-box-${i}`}>
            <rect
              x={box.x0}
              y={box.y0}
              width={box.x1 - box.x0}
              height={box.y1 - box.y0}
              rx={radius}
            />
          </clipPath>
        ))}
      </defs>
      {/* Black on any theme: it dims a photo, not the page. */}
      <rect
        width={width}
        height={height}
        fill="black"
        fillOpacity={0.4}
        mask={`url(#${id}-spot)`}
        className="motion-safe:animate-fade-in"
      />
      {state.boxes.map((box, i) => {
        const w = box.x1 - box.x0;
        const h = box.y1 - box.y0;
        const current = i === state.tracing;
        return (
          <g key={i}>
            <rect
              x={box.x0}
              y={box.y0}
              width={w}
              height={h}
              rx={radius}
              className="stroke-accent motion-safe:animate-trace-box"
              style={{
                transformBox: 'fill-box',
                transformOrigin: 'center',
                animationDelay: `${i * 80}ms`,
              }}
              strokeWidth={stroke}
              strokeDasharray={current ? undefined : `${stroke * 4} ${stroke * 3}`}
              opacity={current ? 1 : 0.6}
              fill={current ? 'var(--color-accent)' : 'none'}
              fillOpacity={current ? 0.08 : 0}
            />
            {current && (
              <g clipPath={`url(#${id}-box-${i})`}>
                <rect
                  x={box.x0}
                  y={box.y0}
                  width={w}
                  height={h}
                  fill={`url(#${id}-sweep)`}
                  className="motion-safe:animate-trace-sweep motion-reduce:hidden"
                  style={{ transformBox: 'fill-box' }}
                />
              </g>
            )}
          </g>
        );
      })}
      {state.outlines.map((outline, i) =>
        outline ? (
          <g key={i}>
            {/* A light halo under the line keeps it apart from the device's outlines. */}
            <path
              d={ring(outline)}
              pathLength={1}
              strokeDasharray="1"
              className="motion-safe:animate-trace-draw"
              stroke="white"
              strokeOpacity={0.85}
              strokeWidth={stroke * 3.2}
              strokeLinejoin="round"
            />
            <path
              d={ring(outline)}
              pathLength={1}
              strokeDasharray="1"
              className="stroke-accent motion-safe:animate-trace-draw"
              strokeWidth={stroke * 1.4}
              strokeLinejoin="round"
            />
          </g>
        ) : null
      )}
    </svg>
  );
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
