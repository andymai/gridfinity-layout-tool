/**
 * The tool that cuts one magnet/screw hole of the bin base socket. Shared by
 * the fused socket (`buildBaseSocket`) and the preview mesh that copies one
 * foot of each kind (`socketPreviewMesh`).
 */

import { cylinder, fuse, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import { buildMagnetHoleCutter } from './magnetHoleCutter';
import type { MagnetHoleStyle } from '@/shared/generation/magnetHoleStyle';

export interface SocketHoleCutterSpec {
  readonly withMagnet: boolean;
  readonly withScrew: boolean;
  readonly magnetRadius: number;
  readonly magnetDepth: number;
  readonly screwRadius: number;
  readonly holeStyle: MagnetHoleStyle;
  readonly socketHeight: number;
}

/**
 * The hole tool for one mouth, its base at z=0, built once per mouth and owned
 * by `scope`. A cell too small to open the chamfer keeps the plain mouth on the
 * same bore, so the magnet still seats where it should.
 */
export function socketHoleCutters(
  scope: DisposalScope,
  spec: SocketHoleCutterSpec
): (chamfer: boolean) => Shape3D {
  const templates = new Map<boolean, Shape3D>();
  return (chamfer: boolean): Shape3D => {
    const cached = templates.get(chamfer);
    if (cached) return cached;
    const magnetCutout = spec.withMagnet
      ? scope.register(
          buildMagnetHoleCutter({
            radius: spec.magnetRadius,
            height: spec.magnetDepth,
            style: { crushRibs: spec.holeStyle.crushRibs, chamfer },
          })
        )
      : null;
    const screwCutout = spec.withScrew
      ? scope.register(cylinder(spec.screwRadius, spec.socketHeight))
      : null;
    // Each single cutout is already registered; only a fused pair is new.
    const cutout: Shape3D =
      magnetCutout && screwCutout
        ? scope.register(unwrap(fuse(magnetCutout, screwCutout)))
        : ((magnetCutout || screwCutout) as Shape3D);
    templates.set(chamfer, cutout);
    return cutout;
  };
}
