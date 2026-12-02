"""The trace: find each tool, then trace it on a full-resolution crop."""

from __future__ import annotations

import io
import json
import math
import time
from collections.abc import Iterator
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


def parse_number_lists(text: str | None, size: int, what: str) -> list[tuple[float, ...]] | None:
    """A JSON list of lists of `size` numbers, or None for no text. A string or
    an object is refused, though Python would iterate it: "1234" is not the
    box (1, 2, 3, 4)."""
    if not text:
        return None
    try:
        value = json.loads(text)
    except ValueError as error:
        raise TraceInputError(f'{what} is not JSON') from error
    ok = isinstance(value, list) and all(
        isinstance(item, list)
        and len(item) == size
        and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in item)
        for item in value
    )
    message = f'{what} must be a JSON list of lists of {size} finite numbers'
    if not ok:
        raise TraceInputError(message)
    try:
        rows = [tuple(float(n) for n in item) for item in value]
    except OverflowError as error:
        raise TraceInputError(message) from error
    # json.loads takes NaN and Infinity.
    if not all(math.isfinite(n) for row in rows for n in row):
        raise TraceInputError(message)
    return rows


PHOTO_FORMATS = ('JPEG', 'PNG', 'WEBP')


def open_photo(data: bytes) -> Image.Image:
    """Decodes as the browser does: EXIF orientation applied, so pixel
    coordinates mean the same on both sides. The size is checked from the
    header, before the pixels are decoded. Bytes Pillow cannot read are a
    TraceInputError, so a caller can tell bad input from its own faults."""
    try:
        # Only what a browser or a phone sends, which keeps the rest of
        # Pillow's decoders out of reach of an upload.
        image = Image.open(io.BytesIO(data), formats=PHOTO_FORMATS)
        if image.width * image.height > MAX_PIXELS:
            raise TraceInputError('photo too large')
        return ImageOps.exif_transpose(image).convert('RGB')
    except Image.DecompressionBombError as error:
        raise TraceInputError('photo too large') from error
    except OSError as error:
        raise TraceInputError('not a readable image') from error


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


def trace_steps(
    image: Image.Image,
    region: list[tuple[float, float]] | None = None,
    hints: list[geometry.Box] | None = None,
) -> Iterator[dict]:
    """The trace as it happens, for a client that shows each step:

    - `found`: the boxes to trace, detections first, then the hints no
      detection covered.
    - `traced`: one for each box, in order, with the tool it gave, or None
      when the box held no tool.
    - `done`: the whole result, as `trace` returns it.

    The result's `ms` counts only the time this generator runs, not the time
    a slow reader keeps it waiting between steps.
    """
    spent = 0.0
    mark = time.monotonic()
    hints = hints or []
    area = check_inputs(image.width, image.height, region, hints)
    result = TraceResult(width=image.width, height=image.height)
    picked = geometry.pick_boxes(models.detect(image), hints, area)
    spent += time.monotonic() - mark
    yield {'type': 'found', 'boxes': [list(box) for box, _ in picked]}
    mark = time.monotonic()
    for index, (box, source) in enumerate(picked):
        x0, y0, x1, y1 = geometry.crop_box(box, image.width, image.height)
        field_ = models.refine(image.crop((x0, y0, x1, y1)))
        ring = geometry.tool_ring(field_, 0.5, box, (x0, y0))
        tool = None
        # A hint's crop can trace a tool the detector already gave whole.
        if ring is not None and not (
            source == 'hint' and geometry.part_of_traced(ring.outline, [t.outline for t in result.tools])
        ):
            tool = TracedTool(outline=ring.outline, holes=ring.holes, source=source)
            result.tools.append(tool)
        spent += time.monotonic() - mark
        yield {'type': 'traced', 'index': index, 'count': len(picked), 'tool': tool}
        mark = time.monotonic()
    result.ms = int((spent + time.monotonic() - mark) * 1000)
    yield {'type': 'done', 'result': result}


def finished(steps: Iterator[dict]) -> TraceResult:
    """The result at the end of `trace_steps`."""
    for step in steps:
        if step['type'] == 'done':
            return step['result']
    raise RuntimeError('trace ended without a result')


def trace(
    image: Image.Image,
    region: list[tuple[float, float]] | None = None,
    hints: list[geometry.Box] | None = None,
) -> TraceResult:
    return finished(trace_steps(image, region, hints))
