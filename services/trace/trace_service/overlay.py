"""The picture that the maker checks in chat: the photo with each outline drawn
on it and named as read_photo_scan names its trace, so "keep t1 and t3" names
two traces."""

from __future__ import annotations

import io

from PIL import Image, ImageDraw, ImageFont

COLOURS = [(255, 64, 129), (0, 200, 255), (255, 200, 0), (120, 255, 90), (190, 120, 255), (255, 140, 40)]
LINE_PX = 3
# A photo under its outlines: JPEG keeps it a tenth of the size of a PNG.
QUALITY = 88


def overlay_jpeg(photo: Image.Image, tools: list[dict], photo_number: int | None = None) -> bytes:
    """`tools` as the trace steps give them: `points` in `photo`'s pixels, and
    `trace`, the trace's number, or None for a tool that read_photo_scan skips."""
    picture = Image.blend(photo.convert('RGB'), Image.new('RGB', photo.size, (0, 0, 0)), 0.35)
    draw = ImageDraw.Draw(picture)
    size = max(14, round(max(picture.size) / 40))
    font = ImageFont.load_default(size=size)
    for tool in tools:
        number = tool.get('trace')
        points = [(float(x), float(y)) for x, y in tool['points']]
        if not isinstance(number, int) or len(points) < 2:
            continue
        colour = COLOURS[(number - 1) % len(COLOURS)]
        draw.line([*points, points[0]], fill=colour, width=LINE_PX, joint='curve')
        top = min(points, key=lambda p: p[1])
        radius = size * 1.1
        x = min(max(top[0], radius), picture.width - radius)
        y = min(max(top[1] - radius - LINE_PX, radius), picture.height - radius)
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=colour)
        draw.text((x, y), f't{number}', fill=(0, 0, 0), font=font, anchor='mm')
    if photo_number is not None:
        draw.text((size, size), f'p{photo_number}', fill=(255, 255, 255), font=font, anchor='lt', stroke_width=2, stroke_fill=(0, 0, 0))
    out = io.BytesIO()
    picture.save(out, format='JPEG', quality=QUALITY)
    return out.getvalue()
