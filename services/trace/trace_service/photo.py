"""One photo that an assistant uploads, traced as the scan page traces it."""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from dataclasses import dataclass

from PIL import Image

from . import finish
from .pipeline import TraceInputError, check_inputs, finished

# The card sizes that the app's own steps take (settingsOf in scripts/trace-finish.ts).
CARD_MM = (10.0, 300.0)

TraceSteps = Callable[[Image.Image, list | None, list], Iterator[dict]]


def settings_of(card_long_mm: str | None, card_short_mm: str | None, keep_holes: str | None) -> dict:
    """The trace settings from the upload's form fields, as the app's steps take them."""
    settings: dict = {}
    if card_long_mm is not None or card_short_mm is not None:
        try:
            long_mm, short_mm = float(card_long_mm or ''), float(card_short_mm or '')
        except ValueError as error:
            raise TraceInputError('give the card as cardLongMm and cardShortMm, in mm') from error
        low, high = CARD_MM
        if not low <= short_mm <= long_mm <= high:
            raise TraceInputError('each side of the card must be 10 to 300 mm, and its short side no longer than its long side')
        settings['card'] = {'longMm': long_mm, 'shortMm': short_mm}
    if keep_holes is not None:
        if keep_holes not in ('true', 'false'):
            raise TraceInputError('keepHoles must be true or false')
        settings['keepHoles'] = keep_holes == 'true'
    return settings


@dataclass(frozen=True)
class TracedPhoto:
    # The copy that the steps traced: the tools' points are in its pixels.
    picture: Image.Image
    # A finished photo, 'none' for a photo with no tool, or None for a reply the steps could not read.
    finished: dict | str | None


def trace_photo(image: Image.Image, settings: dict, trace_steps: TraceSteps, steps=None) -> TracedPhoto:
    traced = finish.trace_copy(image)
    sent = finish.sent_copy(image)
    with (steps or finish.NodeSteps)(traced, sent.size, settings) as run:
        ask = run.ask()
        return TracedPhoto(traced, run.finish(_model_reply(sent, ask, trace_steps)))


def _model_reply(sent: Image.Image, ask: dict | None, trace_steps: TraceSteps) -> dict | None:
    if ask is None:
        return None
    try:
        region = [tuple(float(v) for v in point) for point in ask['region']] if ask.get('region') else None
        hints = [tuple(float(v) for v in box) for box in ask.get('hints') or []]
        check_inputs(sent.width, sent.height, region, hints)
        return finished(trace_steps(sent, region, hints)).to_json()
    except Exception:
        # The scan page keeps its colour pass when the model pass fails, and so does this.
        logging.exception('model pass failed')
        return None
