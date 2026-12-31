import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { smoothModelOutline } from '@/shared/scanTrace/modelOutline';
import type { Point } from '@/shared/scanTrace/types';
import { signedArea } from '@/shared/utils/polygon';
import type { AddPhotoOutlinesInput } from '../contract';

// The long edge of a photo that the smoothing of a sketch is tuned for.
const SKETCH_EDGE_PX = 1568;
// Two marks nearer than this give a scale that one px of error changes by a tenth.
const MIN_SCALE_PX = 10;
// In px of the photo. Less is a line or a dot, and no tool.
const MIN_AREA_PX = 16;

const hundredth = (value: number): number => Math.round(value * 100) / 100;

/**
 * The outlines that an assistant drew by eye on a photo, as the SVG that the
 * page of a photo scan sends: each one smooth, in mm when a scale came. The
 * text holds numbers and path letters alone, whatever the input was.
 */
export function sketchSvg(input: AddPhotoOutlinesInput): Result<string, string> {
  const { scale } = input;
  let mmPerPx: number | null = null;
  if (scale !== undefined) {
    const px = Math.hypot(scale.b[0] - scale.a[0], scale.b[1] - scale.a[1]);
    if (px < MIN_SCALE_PX) {
      return err(
        `The two points of scale lie ${hundredth(px)} px apart, too close for a scale. Take two points at least ${MIN_SCALE_PX} px apart, the farther the better.`
      );
    }
    mmPerPx = scale.lengthMm / px;
  }
  const smoothing = Math.max(input.width, input.height) / SKETCH_EDGE_PX;
  const by = mmPerPx ?? 1;
  const rings: Point[][] = [];
  for (const [index, tool] of input.tools.entries()) {
    const sketch = tool.outline.map(([x, y]) => ({ x, y }));
    const smooth = smoothModelOutline(sketch, smoothing);
    if (smooth.length < 3 || Math.abs(signedArea(smooth)) < MIN_AREA_PX) {
      return err(
        `tools[${index}].outline encloses no area. Give the points in order round the edge of the tool.`
      );
    }
    rings.push(smooth.map((p) => ({ x: hundredth(p.x * by), y: hundredth(p.y * by) })));
  }
  const paths = rings.map(
    (ring) => `<path d="M${ring.map((p) => `${p.x} ${p.y}`).join(' L')} Z"/>`
  );
  const size = `${hundredth(input.width * by)} ${hundredth(input.height * by)}`;
  const units = mmPerPx === null ? '' : ' data-scan-units="mm" data-scan-scale="ruler"';
  return ok(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size}"${units}>${paths.join('')}</svg>`
  );
}
