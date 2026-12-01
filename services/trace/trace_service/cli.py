"""Traces a photo from the command line.

Usage: python -m trace_service.cli PHOTO [--region JSON] [--hints JSON] > out.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .pipeline import open_photo, trace


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('photo', type=Path)
    parser.add_argument('--region', help='JSON list of [x, y] photo pixels to search inside')
    parser.add_argument('--hints', help='JSON list of [x0, y0, x1, y1] boxes from the colour pass')
    args = parser.parse_args()
    image = open_photo(args.photo.read_bytes())
    region = [tuple(p) for p in json.loads(args.region)] if args.region else None
    hints = [tuple(b) for b in json.loads(args.hints)] if args.hints else []
    json.dump(trace(image, region, hints).to_json(), sys.stdout)


if __name__ == '__main__':
    main()
