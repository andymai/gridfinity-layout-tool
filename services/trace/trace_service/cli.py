"""Traces a photo from the command line.

Usage: python -m trace_service.cli PHOTO [--region JSON] [--hints JSON] > out.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .pipeline import TraceInputError, open_photo, trace


def number_lists(text: str, size: int, what: str) -> list[tuple[float, ...]]:
    """A JSON list of lists of `size` numbers. A string or an object is refused,
    though Python would iterate it: "1234" is not the box (1, 2, 3, 4)."""
    value = json.loads(text)
    ok = isinstance(value, list) and all(
        isinstance(item, list)
        and len(item) == size
        and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in item)
        for item in value
    )
    if not ok:
        raise TraceInputError(f'{what} must be a JSON list of lists of {size} numbers')
    return [tuple(float(n) for n in item) for item in value]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('photo', type=Path)
    parser.add_argument('--region', help='JSON list of [x, y] photo pixels to search inside')
    parser.add_argument('--hints', help='JSON list of [x0, y0, x1, y1] boxes from the colour pass')
    args = parser.parse_args()
    try:
        region = number_lists(args.region, 2, '--region') if args.region else None
        hints = number_lists(args.hints, 4, '--hints') if args.hints else []
        result = trace(open_photo(args.photo.read_bytes()), region, hints)
    except (TraceInputError, ValueError, TypeError) as error:
        parser.error(str(error))
    json.dump(result.to_json(), sys.stdout)


if __name__ == '__main__':
    main()
