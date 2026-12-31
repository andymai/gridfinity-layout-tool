/**
 * Lid-top text.
 *
 * Engraves, embosses, through-cuts or lays flat the design's surface text on the
 * lid's top face — or the tray floor when a tray recess is active (the recess owns
 * the visible surface then), or the recessed floor inside the lip on a lip-only
 * stack top. Skipped entirely for FULL stack grids (no flat face left)
 * and polygon (cellMask) lids — both are gated upstream in `resolveLidInputs`,
 * so `inputs.text` is non-null only when text applies.
 *
 * Note that on a lip-only top an EMBOSS raises glyphs off the same floor a
 * stacked bin's feet land on, so the bin no longer seats flat. The panel warns;
 * the geometry is left to the user, matching how through-cut is handled.
 *
 * Print orientation: `exportLid` flips non-tray lids 180° so the top face
 * prints against the bed — engraved text becomes crisp first-layer recesses
 * and embossed glyphs print bed-first under the plate. Tray lids follow the
 * existing tray orientation rules (`keepsNaturalOrientation`).
 */

import { unwrap, fuse, cut } from 'brepjs';
import type { Shape3D, DisposalScope, ValidSolid } from 'brepjs';
import { buildTextSolid, planTextForHost, clipFlatPrism } from './textBuilder';
import type { TextHostOptions } from './textBuilder';
import { pocketCornerRadius } from './generatorConstants';
import { LID_MIN_CORNER_RADIUS } from './lidConstants';
import { STACK_INSET_BOT } from './lidStackGrid';
import { FeatureTag } from './featureTags';
import { collectOrigins } from './pipeline/collectOrigins';
import type { LidInputs } from '@/shared/utils/lidInputs';

/** Solid floor kept below an engraving so it can't pierce into the mating
 *  cavity (plain top) or the enclosed lid interior (tray floor). Engrave
 *  depth is clamped against the host plate minus this. Through-cut mode
 *  pierces deliberately and ignores it. */
export const LID_TEXT_ENGRAVE_FLOOR = 0.4;

/** Effective engrave depth below which the cut is skipped as unprintable
 *  (and geometrically degenerate — the extrusion would be ~epsilon). */
export const MIN_ENGRAVE_DEPTH = 0.05;

interface TextHostFace {
  readonly availW: number;
  readonly availD: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly topZ: number;
  readonly hostThickness: number;
}

function resolveTextHostFace(inputs: LidInputs): TextHostFace {
  // Lip-only stack top: the text sits on the recessed floor inside the
  // lip. That floor is GRID-anchored — the pocket is cut from the nominal
  // socket grid, not the overhang-shifted perimeter — so its fit box and centre
  // come from the grid frame. Deriving them from `lidOuterW`/`outerOffset`
  // would drift the text off-centre by the overhang and let it run under the
  // lip on the grown side.
  if (inputs.stackLipOnly) {
    const totalW = inputs.cellsX * inputs.gridUnitMm;
    const totalD = inputs.cellsY * inputs.gridUnitMmY;
    // Same LID_MIN_CORNER_RADIUS floor `buildStackLipCutter` applies, so the
    // fit box can never assume squarer corners than the floor actually has.
    const cornerR = Math.max(
      pocketCornerRadius(totalW, totalD) - STACK_INSET_BOT,
      LID_MIN_CORNER_RADIUS
    );
    return {
      availW: totalW - 2 * STACK_INSET_BOT - 2 * cornerR,
      availD: totalD - 2 * STACK_INSET_BOT - 2 * cornerR,
      centerX: 0,
      centerY: 0,
      topZ: 0,
      hostThickness: inputs.topThickness,
    };
  }

  const tray = inputs.tray.enabled;
  const inset = tray ? inputs.tray.wallMm : 0;
  // The host face is a rounded rectangle; keeping the fit box clear of the
  // corner radius guarantees the text bbox never overhangs the rounded
  // outline (style margin applies additionally inside buildTextSolid).
  const cornerR = Math.max(inputs.lidCornerR - inset, 0);
  return {
    availW: inputs.lidOuterW - 2 * inset - 2 * cornerR,
    availD: inputs.lidOuterD - 2 * inset - 2 * cornerR,
    // Perimeter frame: the text centers on the physical top
    // face, which shifts with asymmetric overhang.
    centerX: inputs.outerOffsetX,
    centerY: inputs.outerOffsetY,
    // Plate below the text surface: the full floor on a plain top, the shelled
    // remainder under a tray recess (`resolveLidPlateThickness` guarantees
    // ≥ LID_TRAY_FLOOR).
    topZ: tray ? -inputs.tray.depthMm : 0,
    hostThickness: tray ? inputs.topThickness - inputs.tray.depthMm : inputs.topThickness,
  };
}

export interface LidTextBox {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * The lid caption's box and style, or null when the lid has no caption. The
 * caption is fitted in the reading frame and the frame is turned about the face
 * centre, so a quarter turn plans against the swapped sides.
 */
export function lidTextHost(inputs: LidInputs): TextHostOptions | null {
  const text = inputs.text;
  if (!text) return null;
  const { availW, availD } = resolveTextHostFace(inputs);
  const sideways = text.rotation === 90 || text.rotation === 270;
  return {
    text: text.value,
    style: text.style,
    availW: sideways ? availD : availW,
    availD: sideways ? availW : availD,
  };
}

/** The rectangle round the caption, in the frame of the lid. */
export function lidTextBox(inputs: LidInputs): LidTextBox | null {
  const host = lidTextHost(inputs);
  const plan = host && planTextForHost(host);
  if (!plan) return null;
  const { centerX, centerY } = resolveTextHostFace(inputs);
  // `buildTextSolid` turns a caption clockwise.
  const angle = (-(inputs.text?.rotation ?? 0) * Math.PI) / 180;
  const [cos, sin] = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
  const xs = [plan.minX * cos - plan.minY * sin, plan.maxX * cos - plan.maxY * sin];
  const ys = [plan.minX * sin + plan.minY * cos, plan.maxX * sin + plan.maxY * cos];
  return {
    x0: centerX + Math.min(...xs),
    x1: centerX + Math.max(...xs),
    y0: centerY + Math.min(...ys),
    y1: centerY + Math.max(...ys),
  };
}

/**
 * Apply the resolved lid text to the built lid body. Returns the new body
 * (caller-owned via `scope`); returns the input unchanged when the text
 * doesn't fit (auto-fit floor exceeded) or the font isn't loaded — the
 * established silent-skip convention for undersized features.
 */
export function applyLidText(
  scope: DisposalScope,
  body: Shape3D,
  inputs: LidInputs,
  originToTag?: Map<number, number>
): Shape3D {
  const text = inputs.text;
  const host = lidTextHost(inputs);
  if (!text || !host) return body;

  const { centerX, centerY, topZ, hostThickness } = resolveTextHostFace(inputs);

  let depth = text.style.depth;
  if (text.style.mode === 'engrave') {
    depth = Math.min(depth, hostThickness - LID_TEXT_ENGRAVE_FLOOR);
    if (depth < MIN_ENGRAVE_DEPTH) return body;
  }

  const result = buildTextSolid(scope, {
    text: host.text,
    style: host.style,
    availW: host.availW,
    availD: host.availD,
    centerX,
    centerY,
    topZ,
    depth,
    hostThickness,
    angleDeg: text.rotation,
    pivot: 'host',
  });
  if (!result) return body;
  // Any holes are already cut, so a flat caption must not refill them.
  const solid =
    text.style.mode === 'flat' && inputs.cutouts
      ? clipFlatPrism(scope, result.solid, body)
      : result.solid;
  if (!solid) return body;

  // Tag before the boolean so glyph faces surface as TEXT in the mesh face
  // groups, which the lid's preview and 3MF paint in the Text colour.
  if (originToTag) {
    collectOrigins(solid, FeatureTag.TEXT, originToTag);
  }

  scope.register(body);
  return result.op === 'fuse'
    ? unwrap(fuse(body as ValidSolid, solid as ValidSolid))
    : unwrap(cut(body as ValidSolid, solid as ValidSolid));
}
