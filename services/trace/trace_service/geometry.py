"""Pure geometry for the trace service: no models, so it tests on a CPU."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from shapely.geometry import Point, Polygon
from skimage.measure import find_contours

# A crop reaches this share of the tool's box past each side, so the model
# sees the tool's whole edge and some background.
CROP_MARGIN = 0.15
# Two detections that overlap this much are one tool.
SAME_TOOL_IOU = 0.7
# A browser hint this much inside a detection is part of that tool: the colour
# pass can break one tool into a handle piece and a jaw piece.
HINT_COVERED = 0.5
# Outlines are simplified to this, in photo pixels.
SIMPLIFY_PX = 0.25
# A hole smaller than this, in photo pixels, is noise.
MIN_HOLE_PX = 64.0

Box = tuple[float, float, float, float]


@dataclass(frozen=True)
class Ring:
    outline: list[tuple[float, float]]
    holes: list[list[tuple[float, float]]]


def iou(a: Box, b: Box) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def inside_share(inner: Box, outer: Box) -> float:
    """The share of `inner`'s area that lies in `outer`."""
    ix = max(0.0, min(inner[2], outer[2]) - max(inner[0], outer[0]))
    iy = max(0.0, min(inner[3], outer[3]) - max(inner[1], outer[1]))
    area = (inner[2] - inner[0]) * (inner[3] - inner[1])
    return ix * iy / area if area > 0 else 0.0


def in_region(box: Box, region: Polygon | None) -> bool:
    """A box counts when its centre lies in the region, as the browser's search does."""
    if region is None:
        return True
    return region.contains(Point((box[0] + box[2]) / 2, (box[1] + box[3]) / 2))


def pick_boxes(detected: list[Box], hints: list[Box], region: Polygon | None) -> list[tuple[Box, str]]:
    """Detections in the region, best first and without repeats, then each
    browser hint that no detection covers, so a tool the detector missed is
    still traced."""
    kept: list[tuple[Box, str]] = []
    for box in detected:
        if in_region(box, region) and all(iou(box, k) <= SAME_TOOL_IOU for k, _ in kept):
            kept.append((box, 'detected'))
    for box in hints:
        if in_region(box, region) and all(inside_share(box, k) < HINT_COVERED for k, _ in kept):
            kept.append((box, 'hint'))
    return kept


def part_of_traced(outline: list[tuple[float, float]], traced: list[list[tuple[float, float]]]) -> bool:
    """Whether most of a hint's outline lies in a tool already traced."""
    poly = Polygon(outline).buffer(0)
    if poly.area <= 0:
        return True
    return any(poly.intersection(Polygon(t).buffer(0)).area >= HINT_COVERED * poly.area for t in traced)


def crop_box(box: Box, width: int, height: int, margin: float = CROP_MARGIN) -> tuple[int, int, int, int]:
    x0, y0, x1, y1 = box
    mx, my = (x1 - x0) * margin, (y1 - y0) * margin
    return (
        max(int(np.floor(x0 - mx)), 0),
        max(int(np.floor(y0 - my)), 0),
        min(int(np.ceil(x1 + mx)), width),
        min(int(np.ceil(y1 + my)), height),
    )


def _rings(field: np.ndarray, level: float) -> list[Polygon]:
    """Every closed contour of a soft mask at `level`, in (x, y) crop pixels."""
    padded = np.pad(field, 1, mode='constant', constant_values=min(float(field.min()), level - 1.0))
    polys = []
    for c in find_contours(padded, level):
        if len(c) < 4:
            continue
        poly = Polygon(c[:, ::-1] - 1.0)
        if poly.is_valid and poly.area > 0:
            polys.append(poly)
    return polys


def tool_ring(field: np.ndarray, level: float, anchor: Box, offset: tuple[int, int]) -> Ring | None:
    """The outline of the tool a box was found for, with its holes.

    A crop can hold part of a neighbour, so the component that covers most of
    the box wins; a contour inside it is a hole.
    """
    polys = _rings(field, level)
    if not polys:
        return None
    ox, oy = offset
    target = Polygon(
        [(anchor[0] - ox, anchor[1] - oy), (anchor[2] - ox, anchor[1] - oy), (anchor[2] - ox, anchor[3] - oy), (anchor[0] - ox, anchor[3] - oy)]
    )
    by_area = sorted(polys, key=lambda p: p.area, reverse=True)
    # A contour inside a larger one is its hole, not a tool.
    outers = [p for i, p in enumerate(by_area) if not any(q.contains(p) for q in by_area[:i])]
    best = max(outers, key=lambda p: p.intersection(target).area)
    if best.intersection(target).area <= 0:
        return None
    holes = [p for p in by_area if p is not best and best.contains(p) and p.area >= MIN_HOLE_PX]

    def shift(poly: Polygon) -> list[tuple[float, float]]:
        simple = poly.simplify(SIMPLIFY_PX)
        return [(x + ox, y + oy) for x, y in list(simple.exterior.coords)[:-1]]

    return Ring(outline=shift(best), holes=[shift(h) for h in holes])
