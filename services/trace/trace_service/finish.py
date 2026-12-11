"""The app's own trace steps for a photo, in Node, around the model pass.

`finish.mjs` is `scripts/trace-finish.ts` from the app, bundled by
`pnpm run build:trace-finish`; its docstring gives the protocol. It finds the
photo's scale and turns the model's outlines into the SVG that the scan page
sends, so a photo traced here lands as a photo from the page does.
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import threading
from pathlib import Path

from PIL import Image

FINISH_SCRIPT = Path(__file__).with_name('finish.mjs')
# The long edges of the copy the scan page traces (`decodeImageToCanvas`) and
# of the copy it sends the model (`UPLOAD_LIMITS` in serverTrace.ts).
TRACE_EDGE = 1280
SENT_EDGE = 4096
# For each Node step: the wait for the model between them has no deadline here.
TIMEOUT_S = 60.0


class FinishError(RuntimeError):
    """The steps stopped, took too long, or answered in another shape."""


def node_binary() -> str:
    explicit = os.environ.get('TRACE_NODE')
    if explicit:
        return explicit
    try:
        from nodejs_wheel.executable import ROOT_DIR
    except ImportError:
        return 'node'
    return os.path.join(ROOT_DIR, 'bin', 'node')


def _scaled(image: Image.Image, edge: int) -> Image.Image:
    scale = min(1.0, edge / max(image.width, image.height))
    if scale == 1.0:
        return image
    # Math.round, as the app sizes the copy: Python's round() halves to even.
    size = (max(1, math.floor(image.width * scale + 0.5)), max(1, math.floor(image.height * scale + 0.5)))
    return image.resize(size, Image.Resampling.BILINEAR, reducing_gap=2.0)


def trace_copy(image: Image.Image) -> Image.Image:
    return _scaled(image, TRACE_EDGE)


def sent_copy(image: Image.Image) -> Image.Image:
    return _scaled(image, SENT_EDGE)


class NodeSteps:
    """One photo through the steps: `ask` before the model pass, `finish` after it."""

    def __init__(
        self,
        traced: Image.Image,
        sent: tuple[int, int],
        settings: dict,
        *,
        script: Path = FINISH_SCRIPT,
        node: str | None = None,
        timeout: float = TIMEOUT_S,
    ):
        header = {'width': traced.width, 'height': traced.height, 'sent': {'width': sent[0], 'height': sent[1]}, 'settings': settings}
        self._input = (json.dumps(header) + '\n').encode() + traced.convert('RGBA').tobytes()
        self._process = subprocess.Popen(
            [node or node_binary(), str(script)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        self._timeout = timeout
        self._timer: threading.Timer | None = None
        self._stderr = b''
        self._ended = False

    def __enter__(self) -> NodeSteps:
        return self

    def __exit__(self, *_exc) -> None:
        self.close()

    def ask(self) -> dict | None:
        """What to send the model; None when the photo stays with the colour pass."""
        return self._step(self._input, 'ask')

    def finish(self, reply: dict | None):
        """The finished photo, 'none' when it holds no tool, or None for a reply the steps cannot read."""
        return self._step((json.dumps({'reply': reply}) + '\n').encode(), 'finished')

    def _step(self, data: bytes, key: str):
        # A step that hangs is killed, which ends the read that waits on it.
        self._timer = threading.Timer(self._timeout, self._process.kill)
        self._timer.start()
        try:
            self._write(data)
            return self._read(key)
        finally:
            self._timer.cancel()

    def close(self) -> None:
        self._end()

    def _end(self) -> None:
        if self._ended:
            return
        self._ended = True
        if self._timer is not None:
            self._timer.cancel()
        if self._process.poll() is None:
            self._process.kill()
        _out, self._stderr = self._process.communicate()

    def _write(self, data: bytes) -> None:
        try:
            assert self._process.stdin is not None
            self._process.stdin.write(data)
            self._process.stdin.flush()
        except OSError as error:
            raise FinishError(self._reason()) from error

    def _read(self, key: str):
        assert self._process.stdout is not None
        line = self._process.stdout.readline()
        if not line:
            raise FinishError(self._reason())
        try:
            return json.loads(line)[key]
        except (ValueError, KeyError, TypeError) as error:
            raise FinishError('the trace steps answered in another shape') from error

    def _reason(self) -> str:
        self._end()
        return self._stderr.decode('utf-8', 'replace').strip() or 'the trace steps stopped'
