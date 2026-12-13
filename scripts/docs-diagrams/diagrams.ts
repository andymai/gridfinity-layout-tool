import { GRIDFINITY_SPEC as G } from '../../src/shared/printSettings/gridfinityGeometry';
import { DEFAULT_BIN_PARAMS } from '../../src/shared/constants/bin';
import { binDimensions } from '../../src/shared/types/bin';
import { binInteriorDimensions } from '../../src/features/bin-designer/utils/interiorDimensions';
import { Sheet } from './sheet';
import type { Pt } from './sheet';

const fmt = (mm: number): string => String(Math.round(mm * 100) / 100);

const EDGE = G.TOLERANCE / 2;
const FOOT_VERTICAL = G.SOCKET_HEIGHT - G.SOCKET_SMALL_TAPER - G.SOCKET_BIG_TAPER;
const POCKET_VERTICAL = G.BASEPLATE_HEIGHT - G.BASEPLATE_SMALL_TAPER - G.BASEPLATE_BIG_TAPER;
const LIP_TAPER_WIDTH = G.LIP_SMALL_TAPER + G.LIP_BIG_TAPER;

/** A foot's flank, from its underside corner up to the bin's outer face, inset from that face. */
const FOOT: readonly Pt[] = [
  [G.SOCKET_SMALL_TAPER + G.SOCKET_BIG_TAPER, 0],
  [G.SOCKET_BIG_TAPER, G.SOCKET_SMALL_TAPER],
  [G.SOCKET_BIG_TAPER, G.SOCKET_SMALL_TAPER + FOOT_VERTICAL],
  [0, G.SOCKET_HEIGHT],
];

/** A pocket wall, from the drawer bottom up to the ridge, inset from the cell edge. */
const POCKET: readonly Pt[] = [
  [G.BASEPLATE_SMALL_TAPER + G.BASEPLATE_BIG_TAPER, 0],
  [G.BASEPLATE_BIG_TAPER, G.BASEPLATE_SMALL_TAPER],
  [G.BASEPLATE_BIG_TAPER, G.BASEPLATE_SMALL_TAPER + POCKET_VERTICAL],
  [0, G.BASEPLATE_HEIGHT],
];

/**
 * The lip's inner face, from the peak down to the wall's inner face, inset from
 * the outer face and measured from the wall top. Below the wall top the throat
 * runs on `LIP_SUPPORT_DROP`, then a 45° support meets the wall.
 */
function lipFace(wall: number): Pt[] {
  return [
    [0, G.LIP_HEIGHT],
    [G.LIP_BIG_TAPER, G.LIP_SMALL_TAPER + G.LIP_VERTICAL_PART],
    [G.LIP_BIG_TAPER, G.LIP_SMALL_TAPER],
    [LIP_TAPER_WIDTH, 0],
    [LIP_TAPER_WIDTH, -G.LIP_SUPPORT_DROP],
    [wall, -(G.LIP_SUPPORT_DROP + LIP_TAPER_WIDTH - wall)],
  ];
}

const place = (profile: readonly Pt[], at: number, dir: 1 | -1, lift = 0): Pt[] =>
  profile.map(([x, z]) => [at + dir * x, z + lift]);

/** The plate between two cells: both pocket walls, which meet at the cell edge. */
const ridge = (at: number): Pt[] => [...place(POCKET, at, -1), ...place(POCKET, at, 1).reverse()];

const WALL = DEFAULT_BIN_PARAMS.wallThickness;

function footProfile(): string {
  const S = 40;
  const [left, right, top] = [-4.4, 4.4, 8.4];
  const s = new Sheet('foot-profile', 660, 440, S, 154 - left * S, 44 + top * S);
  const floorTop = floorTopMm();

  for (const dir of [1, -1] as const) {
    const flank = place(FOOT, dir * EDGE, dir);
    const wallIn = dir * (EDGE + WALL);
    const end = dir > 0 ? right : left;
    s.section(
      [[end, 0], ...flank, [dir * EDGE, top], [wallIn, top], [wallIn, floorTop], [end, floorTop]],
      'bin'
    );
    s.edge([[end, 0], ...flank, [dir * EDGE, top]]);
    s.edge([
      [wallIn, top],
      [wallIn, floorTop],
      [end, floorTop],
    ]);
    s.caption([dir * (EDGE + WALL + (right - EDGE - WALL) / 2), (floorTop + top) / 2], 'Bin');
  }
  s.section(ridge(0), 'plate');
  s.edge(ridge(0), true);
  s.reference([left, 0], [right, 0]);
  s.caption([0, -0.6], 'Baseplate');
  s.caption([3.3, -0.6], 'Drawer bottom');

  const [f0, f1, f2, f3] = place(FOOT, EDGE, 1) as [Pt, Pt, Pt, Pt];
  const near = s.x(right) + 22;
  const far = s.x(right) + 72;
  s.vdim(near, f0[1], f1[1], [f0[0], f1[0]], fmt(G.SOCKET_SMALL_TAPER));
  s.vdim(near, f1[1], f2[1], [f1[0], f2[0]], fmt(FOOT_VERTICAL));
  s.vdim(near, f2[1], f3[1], [f2[0], f3[0]], fmt(G.SOCKET_BIG_TAPER));
  s.vdim(far, f0[1], f3[1], [f0[0], f3[0]], `${fmt(G.SOCKET_HEIGHT)} mm`);

  const [p0, p1, p2, p3] = place(POCKET, 0, -1) as [Pt, Pt, Pt, Pt];
  const nearL = s.x(left) - 22;
  const farL = s.x(left) - 72;
  s.vdim(nearL, p0[1], p1[1], [p0[0], p1[0]], fmt(G.BASEPLATE_SMALL_TAPER));
  s.vdim(nearL, p1[1], p2[1], [p1[0], p2[0]], fmt(POCKET_VERTICAL));
  s.vdim(nearL, p2[1], p3[1], [p2[0], p3[0]], fmt(G.BASEPLATE_BIG_TAPER));
  s.vdim(farL, p0[1], p3[1], [p0[0], p3[0]], `${fmt(G.BASEPLATE_HEIGHT)} mm`);

  s.headline([(near + far) / 2, s.y(G.SOCKET_HEIGHT) - 26], 'Foot');
  s.headline([(nearL + farL) / 2, s.y(G.SOCKET_HEIGHT) - 26], 'Pocket');
  s.hdim(s.y(top) - 14, -EDGE, EDGE, [top, top], `${fmt(G.TOLERANCE)} mm`);
  return s.svg();
}

function lipProfile(): string {
  const S = 40;
  const [left, right, bottom, top] = [-1.6, 5.2, -3.6, G.LIP_HEIGHT];
  const s = new Sheet('lip-profile', 400, 420, S, 40 - left * S, 64 + top * S);
  const face = lipFace(WALL);
  const last = face.at(-1) as Pt;
  s.section([[0, bottom], ...face, [last[0], bottom]], 'bin');
  s.edge([[0, bottom], ...face, [last[0], bottom]]);
  s.reference([left, 0], [right, 0]);
  s.caption([4.1, -0.45], 'Top of the wall');
  s.caption([-0.8, -2], 'Outside');
  s.caption([4.1, -2], 'Inside');

  const [peak, bend, throat, base] = face as [Pt, Pt, Pt, Pt];
  const near = s.x(right) - 40;
  const far = s.x(right) + 10;
  s.vdim(near, base[1], throat[1], [base[0], throat[0]], fmt(G.LIP_SMALL_TAPER));
  s.vdim(near, throat[1], bend[1], [throat[0], bend[0]], fmt(G.LIP_VERTICAL_PART));
  s.vdim(near, bend[1], peak[1], [bend[0], peak[0]], fmt(G.LIP_BIG_TAPER));
  s.vdim(far, base[1], peak[1], [base[0], peak[0]], `${fmt(G.LIP_HEIGHT)} mm`);
  s.hdim(s.y(top) - 18, 0, LIP_TAPER_WIDTH, [top, 0], `${fmt(LIP_TAPER_WIDTH)} mm`);
  return s.svg();
}

function floorTopMm(): number {
  const params = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, height: 3 };
  const { floorZ, wallHeight } = binDimensions(params);
  const interior = binInteriorDimensions(params);
  if (!interior) throw new Error('the default bin has no cavity');
  return floorZ + wallHeight - interior.heightMm;
}

function binSection(): string {
  const S = 5;
  const height = 3;
  const params = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, height };
  const { outerW, floorZ, wallHeight } = binDimensions(params);
  const wallTop = floorZ + wallHeight;
  const floorTop = floorTopMm();
  const pitch = G.GRID_SIZE;
  const [left, right] = [-4, 2 * pitch + 4];
  const s = new Sheet(
    'bin-section',
    740,
    270,
    S,
    170 - left * S,
    52 + (wallTop + G.LIP_HEIGHT) * S
  );

  const [x0, x1] = [EDGE, EDGE + outerW];
  const lip = (at: number, dir: 1 | -1): Pt[] => place(lipFace(WALL), at, dir, wallTop);
  const divider = pitch;
  const half = DEFAULT_BIN_PARAMS.compartments.thickness / 2;
  const outline: Pt[] = [
    ...place(FOOT, x0, 1),
    ...lip(x0, 1),
    [x0 + WALL, floorTop],
    [divider - half, floorTop],
    [divider - half, wallTop],
    [divider + half, wallTop],
    [divider + half, floorTop],
    [x1 - WALL, floorTop],
    ...lip(x1, -1).reverse(),
    ...place(FOOT, x1, -1).reverse(),
    ...place(FOOT, pitch + EDGE, 1),
    ...place(FOOT, pitch - EDGE, -1).reverse(),
  ];
  s.section(outline, 'bin');
  s.edge(outline, true);
  for (const at of [0, pitch, 2 * pitch]) {
    s.section(ridge(at), 'plate');
    s.edge(ridge(at), true);
  }
  s.reference([left, 0], [right, 0]);
  s.caption([pitch / 2, (floorTop + wallTop) / 2], 'Compartment');

  const column = s.x(right) + 14;
  s.label([column, s.y(wallTop + 2)], [x1 - 0.9, wallTop + 1.6], 'Stacking lip');
  s.label([column, s.y(13)], [x1 - WALL / 2, 13], 'Wall');
  s.label([column, s.y(floorTop - 0.4)], [70, (G.SOCKET_HEIGHT + floorTop) / 2], 'Floor');
  s.label([column, s.y(2.6)], [66, 2.6], 'Foot');
  s.label([column, s.y(0) + 18], [2 * pitch + 1.4, 1.2], 'Baseplate');
  s.label([s.x(divider) + 46, s.y(wallTop + G.LIP_HEIGHT) - 16], [divider, wallTop - 3], 'Divider');

  const axis = s.x(left) - 22;
  s.vdim(
    axis,
    0,
    wallTop,
    [x0 + FOOT[0][0], x0],
    `${fmt(wallTop)} mm = ${height} × ${fmt(G.HEIGHT_UNIT)} mm`
  );
  s.vdim(axis, wallTop, wallTop + G.LIP_HEIGHT, [x0, x0], `lip ${fmt(G.LIP_HEIGHT)} mm`);
  s.hdim(
    s.y(0) + 26,
    pitch,
    2 * pitch,
    [G.BASEPLATE_HEIGHT, G.BASEPLATE_HEIGHT],
    `${fmt(pitch)} mm grid unit`
  );
  s.hdim(s.y(0) + 62, x0, x1, [G.SOCKET_HEIGHT, G.SOCKET_HEIGHT], `${fmt(outerW)} mm bin`);
  return s.svg();
}

export const DIAGRAMS: Readonly<Record<string, () => string>> = {
  'bin-section': binSection,
  'foot-profile': footProfile,
  'lip-profile': lipProfile,
};
