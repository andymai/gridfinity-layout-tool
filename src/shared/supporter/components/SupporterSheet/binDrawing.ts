/** `tone` names a color variable of ThanksScene.css. */
export interface Face {
  readonly d: string;
  readonly tone: string;
}

type Point = readonly [x: number, y: number, z: number];

/** Gridfinity sizes in mm. The foot and the plate are a little taller than real ones, so the steps show. */
const PITCH = 42;
const BODY = 20.75;
const FOOT = 7;
const LIP = 4.4;
const UNIT = 7;
/** What a real foot takes of the height of a bin. */
const SEATED = 4.75;
const CORNER_STEPS = 4;

const ACROSS = 0.866;
const DOWN = 0.42;

const project = ([x, y, z]: Point): string =>
  `${((x - y) * ACROSS).toFixed(1)} ${((x + y) * DOWN - z).toFixed(1)}`;

const shape = (points: readonly Point[]): string => `M${points.map(project).join('L')}Z`;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly halfX: number;
  readonly halfY: number;
}

/** A rounded rectangle at height `z`. It starts at the right of the picture and goes along the front. */
function ring({ x, y, halfX, halfY }: Box, inset: number, radius: number, z: number): Point[] {
  const toX = halfX - inset - radius;
  const toY = halfY - inset - radius;
  const corners = [
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ] as const;
  // Half a corner early, so that index 0 is the point at the right of the picture.
  return corners.flatMap(([sideX, sideY], corner) =>
    Array.from({ length: CORNER_STEPS + 1 }, (_, step): Point => {
      const angle = ((corner - 1 + step / CORNER_STEPS) * Math.PI) / 2;
      return [
        x + sideX * toX + radius * Math.cos(angle),
        y + sideY * toY + radius * Math.sin(angle),
        z,
      ];
    })
  );
}

const PER_CORNER = CORNER_STEPS + 1;
/** Where the outline of a ring turns from its back to its front, at the two ends of the picture. */
const RIGHT = CORNER_STEPS / 2;
const LEFT = 2 * PER_CORNER + RIGHT;

const front = (points: readonly Point[]): readonly Point[] => points.slice(RIGHT, LEFT + 1);
const back = (points: readonly Point[]): readonly Point[] => [
  ...points.slice(LEFT),
  ...points.slice(0, RIGHT + 1),
];

/** The band between two rings, cut where its tone changes: the right face, the corner, the left face. */
function band(
  lower: readonly Point[],
  upper: readonly Point[],
  tones: readonly [right: string, corner: string, left: string]
): Face[] {
  const first = PER_CORNER - RIGHT;
  const cuts = [0, first + 1, first + CORNER_STEPS - 1, lower.length - 1];
  return tones.map((tone, i) => ({
    tone,
    d: shape([
      ...lower.slice(cuts[i], cuts[i + 1] + 1),
      ...upper.slice(cuts[i], cuts[i + 1] + 1).reverse(),
    ]),
  }));
}

/** Cells of the baseplate, counted from the one in its middle. */
export interface Place {
  readonly column: number;
  readonly row: number;
  readonly columns?: number;
  readonly rows?: number;
}

export interface BinAt extends Place {
  readonly units: number;
}

const boxOf = ({ column, row, columns = 1, rows = 1 }: Place): Box => ({
  x: (column + (columns - 1) / 2) * PITCH,
  y: (row + (rows - 1) / 2) * PITCH,
  halfX: (columns * PITCH) / 2 - (PITCH / 2 - BODY),
  halfY: (rows * PITCH) / 2 - (PITCH / 2 - BODY),
});

/** The faces of a bin from back to front, so that each one covers what is behind it. */
export function binFaces(bin: BinAt, feet = false): Face[] {
  const box = boxOf(bin);
  const top = bin.units * UNIT - SEATED + LIP;
  const base = ring(box, 0, 3.75, 0);
  const outer = ring(box, 0, 3.75, top);
  const inner = ring(box, 1.3, 2.6, top);
  const ledge = ring(box, 3.4, 1.6, top - 2.8);
  const wall = ring(box, 1.8, 2.2, top - 4.6);
  const floor = ring(box, 1.8, 2.2, 1.6);
  const sole = ring(box, 5, 1, -FOOT);
  const step = ring(box, 3.2, 2, -FOOT + 1.6);
  const neck = ring(box, 3.2, 2, -FOOT + 4);
  const foot = feet
    ? [
        ...band(front(sole), front(step), ['under-right', 'under-corner', 'under-left']),
        ...band(front(step), front(neck), ['right', 'corner', 'left']),
        ...band(front(neck), front(base), ['under-right', 'under-corner', 'under-left']),
      ]
    : [];
  return [
    ...foot,
    { tone: 'floor', d: shape(floor) },
    ...band(back(floor), back(wall), ['in-left', 'in-corner', 'in-right']),
    ...band(back(wall), back(ledge), ['in-left', 'in-corner', 'in-right']),
    ...band(back(ledge), back(inner), ['ledge', 'ledge', 'ledge']),
    ...band(front(base), front(outer), ['right', 'corner', 'left']),
    { tone: 'rim', d: shape(outer) + shape(inner) },
  ];
}

/** The baseplate without its sockets, `cells` wide and deep. */
export function plateFaces(cells: number): Face[] {
  const half = (cells * PITCH) / 2;
  const box: Box = { x: 0, y: 0, halfX: half, halfY: half };
  const top = ring(box, 0, 4, 0);
  return [
    ...band(front(ring(box, 0, 4, -FOOT - 1)), front(top), [
      'plate-right',
      'plate-corner',
      'plate-left',
    ]),
    { tone: 'plate', d: shape(top) },
  ];
}

const openingOf = (at: Place): readonly Point[] => ring(boxOf(at), 0.8, 3.2, 0);

/** The inside of a socket of the baseplate. It shows only through the opening, `rimLine`. */
export function socketFaces(at: Place): Face[] {
  const box = boxOf(at);
  const slope = ring(box, 4, 1.8, -3);
  const wall = ring(box, 4, 1.8, -FOOT + 0.6);
  return [
    { tone: 'socket', d: shape(openingOf(at)) },
    ...band(back(wall), back(slope), ['wall-left', 'wall-corner', 'wall-right']),
    ...band(back(slope), back(openingOf(at)), ['slope-left', 'slope-corner', 'slope-right']),
  ];
}

/** The line that light runs along: the rim of a bin, or the opening of a socket. */
export const rimLine = (at: Place, units: number | null): string =>
  units === null
    ? shape(openingOf(at))
    : shape(ring(boxOf(at), 0.65, 3.1, units * UNIT - SEATED + LIP));

/** All that shows of a bin in the middle cell: its foot goes behind the front of its socket. */
export const SEAT = `M-300-300H300V0L${front(ring(boxOf({ column: 0, row: 0 }), 0, 3.75, 0))
  .map(project)
  .join('L')}L-300 0Z`;

/** Where a label sits on the left face of a bin in the middle cell: x goes along the wall, y goes down. */
export const LABEL_PLACE = `matrix(${ACROSS} ${DOWN} 0 1 ${(-2 * BODY * ACROSS).toFixed(2)} 0)`;
