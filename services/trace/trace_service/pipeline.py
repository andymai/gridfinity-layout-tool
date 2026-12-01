"""The trace: find each tool, then trace it on a full-resolution crop."""

from __future__ import annotations

import io
import time
from dataclasses import asdict, dataclass, field

from PIL import Image, ImageOps
from shapely.geometry import Polygon

from . import geometry, models

# Larger photos are refused rather than decoded: a phone photo is under 50 MP.
MAX_PIXELS = 50_000_000
MAX_HINTS = 32
MAX_REGION_POINTS = 64


@dataclass
class TracedTool:
    outline: list[tuple[float, float]]
    holes: list[list[tuple[float, float]]]
    source: str


@dataclass
class TraceResult:
    width: int
    height: int
    tools: list[TracedTool] = field(default_factory=list)
    ms: int = 0
    refiner_revision: str = models.BIREFNET_REVISION

    def to_json(self) -> dict:
        return asdict(self)


class TraceInputError(ValueError):
    """The request cannot be traced as sent."""


def open_photo(data: bytes) -> Image.Image:
    """Decodes as the browser does: EXIF orientation applied, so pixel
    coordinates mean the same on both sides. The size is checked from the
    header, before the pixels are decoded."""
    image = Image.open(io.BytesIO(data))
    if image.width * image.height > MAX_PIXELS:
        raise TraceInputError('photo too large')
    return ImageOps.exif_transpose(image).convert('RGB')


def check_inputs(
    width: int, height: int, region: list[tuple[float, float]] | None, hints: list[geometry.Box]
) -> Polygon | None:
    # Here as well as in open_photo, for a caller that decodes the photo itself.
    if width * height > MAX_PIXELS:
        raise TraceInputError('photo too large')
    if len(hints) > MAX_HINTS:
        raise TraceInputError('too many hints')
    for x0, y0, x1, y1 in hints:
        if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
            raise TraceInputError('hint outside the photo')
    if region is None:
        return None
    if not 3 <= len(region) <= MAX_REGION_POINTS:
        raise TraceInputError('region needs 3 to 64 points')
    poly = Polygon(region)
    if not poly.is_valid or poly.area <= 0:
        raise TraceInputError('region is not a simple polygon')
    return poly


def trace(
    image: Image.Image,
    region: list[tuple[float, float]] | None = None,
    hints: list[geometry.Box] | None = None,
) -> TraceResult:
    started = time.monotonic()
    hints = hints or []
    area = check_inputs(image.width, image.height, region, hints)
    result = TraceResult(width=image.width, height=image.height)
    for box, source in geometry.pick_boxes(models.detect(image), hints, area):
        x0, y0, x1, y1 = geometry.crop_box(box, image.width, image.height)
        field_ = models.refine(image.crop((x0, y0, x1, y1)))
        ring = geometry.tool_ring(field_, 0.5, box, (x0, y0))
        if ring is None:
            continue
        # A hint's crop can trace a tool the detector already gave whole.
        if source == 'hint' and geometry.part_of_traced(ring.outline, [t.outline for t in result.tools]):
            continue
        result.tools.append(TracedTool(outline=ring.outline, holes=ring.holes, source=source))
    result.ms = int((time.monotonic() - started) * 1000)
    return result
