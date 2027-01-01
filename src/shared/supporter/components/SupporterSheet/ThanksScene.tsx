import { useId } from 'react';
import type { CSSProperties, JSX } from 'react';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { binFaces, LABEL_PLACE, plateFaces, rimLine, SEAT, socketFaces } from './binDrawing';
import type { BinAt, Face, Place } from './binDrawing';
import './ThanksScene.css';

/** From back to front, so that each bin covers what is behind it. The cells in front stay open. */
const NEIGHBORS: readonly BinAt[] = [
  { column: -1, row: -1, columns: 2, units: 4 },
  { column: 1, row: -1, units: 2 },
  { column: -1, row: 0, rows: 2, units: 2 },
];
const OPEN: readonly Place[] = [
  { column: 1, row: 0 },
  { column: 0, row: 1 },
  { column: 1, row: 1 },
];
const MIDDLE: Place = { column: 0, row: 0 };

const vars = (values: Readonly<Record<`--${string}`, string | number>>): CSSProperties => values;

/** How far a bin or a socket is from the middle cell, in cells. */
const farAway = ({ column, row, columns = 1, rows = 1 }: Place): CSSProperties =>
  vars({ '--far': Math.hypot(column + (columns - 1) / 2, row + (rows - 1) / 2).toFixed(2) });

const Faces = ({ faces }: { readonly faces: readonly Face[] }): JSX.Element[] =>
  faces.map(({ d, tone }) => (
    <path key={d} d={d} fillRule="evenodd" style={vars({ '--tone': `var(--${tone})` })} />
  ));

const Socket = ({ at }: { readonly at: Place }): JSX.Element => {
  const opening = useId();
  return (
    <>
      <clipPath id={opening}>
        <path d={rimLine(at, null)} />
      </clipPath>
      <g clipPath={`url(#${opening})`}>
        <Faces faces={socketFaces(at)} />
      </g>
    </>
  );
};

/** A bin in the maker's accent color takes the middle cell of a baseplate: the app icon, and the supporters wall. */
export function ThanksScene(): JSX.Element {
  const seat = useId();
  const glow = useId();
  return (
    <svg
      className="thanks-scene h-56 w-full overflow-visible"
      viewBox="-120 -96 240 162"
      aria-hidden="true"
    >
      <clipPath id={seat}>
        <path d={SEAT} />
      </clipPath>
      {/* Safari paints no CSS filter on a part of an SVG. */}
      <filter
        id={glow}
        x="-50%"
        y="-100%"
        width="200%"
        height="300%"
        colorInterpolationFilters="sRGB"
      >
        <feDropShadow dx="0" dy="0" stdDeviation="8" floodColor="var(--mine)" />
      </filter>
      <g className="thanks-scene__plate">
        <Faces faces={plateFaces(3)} />
        {OPEN.map((at) => (
          <g key={`${at.column},${at.row}`} style={farAway(at)}>
            <Socket at={at} />
            <path className="thanks-scene__light" d={rimLine(at, null)} />
          </g>
        ))}
        {NEIGHBORS.map((bin) => (
          <g
            key={`${bin.column},${bin.row}`}
            className="thanks-scene__neighbor"
            style={farAway(bin)}
          >
            <Faces faces={binFaces(bin)} />
            <path className="thanks-scene__light" d={rimLine(bin, bin.units)} />
          </g>
        ))}
        <g className="thanks-scene__socket" filter={`url(#${glow})`}>
          <Socket at={MIDDLE} />
        </g>
        <g clipPath={`url(#${seat})`}>
          <g className="thanks-scene__mine">
            <Faces faces={binFaces({ ...MIDDLE, units: 5 }, true)} />
            <g transform={LABEL_PLACE}>
              <g className="thanks-scene__label">
                <rect x="8.25" y="-26" width="25" height="14.5" rx="1.8" fill="#fff" />
                <path transform="translate(14.75 -24.9) scale(.5)" d={ICON_PATHS.heart[0]} />
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
