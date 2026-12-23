import { clone, draw, fuseAll, unwrap, withScope } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { FitCheckTag, ResolvedBaseplateParams } from '@/shared/types/bin';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import {
  FIT_CHECK_TAG_OVERLAP_MM,
  FIT_CHECK_TAG_TEXT_HEIGHT_MM,
  FIT_CHECK_TAG_THICKNESS_MM,
  fitCheckTagSize,
} from '@/shared/generation/fitCheckTag';
import { sketch } from './meshUtils';
import { buildTextSolid, planTextForHost } from './textBuilder';
import type { TextHostOptions } from './textBuilder';

type Point = readonly [number, number];

/**
 * Fuse the fit check tag onto a plate built with its top at Z = 0 and its bottom
 * at `-totalHeight`. Returns a new solid; the caller still owns `plate`.
 *
 * The tag is drawn along +X. For a strip that runs along Y, it turns a quarter
 * counterclockwise with its text, which puts the strip on the tag's upper side,
 * so the overlap goes there.
 */
export function fuseFitCheckTag(
  plate: Shape3D,
  params: ResolvedBaseplateParams,
  tag: FitCheckTag,
  totalHeight: number
): Shape3D {
  const { fontMm, bodyMm, pointMm, reachMm } = fitCheckTagSize(tag.text, params.nozzleSizeMm);
  const onBack = tag.side === 'back';
  const half = reachMm / 2;
  const midX = (params.paddingRight - params.paddingLeft) / 2;
  const midY = (params.paddingBack - params.paddingFront) / 2;
  const wallX = (params.width * params.gridUnitMm) / 2 + params.paddingRight;
  const wallY = (params.depth * (params.gridUnitMmY ?? params.gridUnitMm)) / 2 + params.paddingBack;
  const place = ([x, y]: Point): [number, number] =>
    onBack ? [midX + x, wallY + half + y] : [wallX + half - y, midY + x];

  const x0 = -(bodyMm + pointMm) / 2;
  const x1 = x0 + bodyMm;
  const body: Point[] = onBack
    ? [
        [x0, -half - FIT_CHECK_TAG_OVERLAP_MM],
        [x1, -half - FIT_CHECK_TAG_OVERLAP_MM],
        [x1, -half],
        [x1 + pointMm, 0],
        [x1, half],
        [x0, half],
      ]
    : [
        [x0, -half],
        [x1, -half],
        [x1 + pointMm, 0],
        [x1, half],
        [x1, half + FIT_CHECK_TAG_OVERLAP_MM],
        [x0, half + FIT_CHECK_TAG_OVERLAP_MM],
      ];
  const [first, ...rest] = body.map(place);
  const topZ = FIT_CHECK_TAG_THICKNESS_MM - totalHeight;

  return withScope((scope: DisposalScope): Shape3D => {
    const outline = rest.reduce((pen, point) => pen.lineTo(point), draw(first)).close();
    const base = scope.register(sketch(outline, 'XY', topZ).extrude(-FIT_CHECK_TAG_THICKNESS_MM));

    const options: TextHostOptions = {
      text: tag.text,
      style: {
        ...DEFAULT_TEXT_STYLE_DEFAULTS,
        font: 'jetbrains-mono',
        mode: 'emboss',
        depth: FIT_CHECK_TAG_TEXT_HEIGHT_MM,
        margin: 0,
        sizeMode: 'fixed',
        fixedSize: fontMm,
        minFontSize: fontMm,
        maxFontSize: fontMm,
      },
      availW: bodyMm,
      // The plan keeps room for a descender, which these capitals never ink.
      availD: reachMm + fontMm,
    };
    const plan = planTextForHost(options);
    const [centerX, centerY] = place([(x0 + x1) / 2, 0]);
    const text =
      plan &&
      buildTextSolid(scope, {
        ...options,
        plan,
        centerX: centerX - (plan.minX + plan.maxX) / 2,
        centerY: centerY - (plan.minY + plan.maxY) / 2,
        // An angle turns a caption clockwise about its own ink.
        angleDeg: onBack ? 0 : -90,
        topZ,
        depth: FIT_CHECK_TAG_TEXT_HEIGHT_MM,
        hostThickness: FIT_CHECK_TAG_THICKNESS_MM,
      });

    const solids = [plate, base, ...(text ? [text.solid] : [])] as ValidSolid[];
    return unwrap(clone(scope.register(unwrap(fuseAll(solids)))));
  });
}
