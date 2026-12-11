"""Sends a photo's outlines to the app's scan, as the scan page's phone sends
them: `POST /api/scan-session/<scan>` with `{"svg"}`. The scan id comes from a
signed token, so it is a well-formed id and the path holds nothing else.

`X-Trace-Relay: v1.<exp>.<signature>` tells the app that this service sent
it, so the app does not hold every assistant's photo to one address's upload
limit. The signature is HMAC-SHA256, with the trace token's secret, over
`relay.v1.<scan>.<exp>.<sha256 hex of the svg>`; `api/_lib/traceToken.ts`
checks it. Keep the two files in step.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import urllib.error
import urllib.request
from typing import Literal, NamedTuple

TIMEOUT_S = 15.0
SIGNATURE_TTL_S = 120

Status = Literal['added', 'expired', 'full', 'refused']


class Sent(NamedTuple):
    status: Status
    # The photo's number in its scan, as read_photo_scan names it, when the app gives it.
    photo: int | None = None


def relay_signature(secret: str, scan: str, svg: str, exp: int) -> str:
    digest = hashlib.sha256(svg.encode()).hexdigest()
    mac = hmac.new(secret.encode(), f'relay.v1.{scan}.{exp}.{digest}'.encode(), hashlib.sha256).digest()
    return f"v1.{exp}.{base64.urlsafe_b64encode(mac).rstrip(b'=').decode()}"


def send_outlines(origin: str, scan: str, svg: str, secret: str, opener=urllib.request.urlopen, now=time.time) -> Sent:
    signature = relay_signature(secret, scan, svg, int(now()) + SIGNATURE_TTL_S)
    request = urllib.request.Request(
        f'{origin}/api/scan-session/{scan}',
        data=json.dumps({'svg': svg}).encode(),
        headers={'Content-Type': 'application/json', 'User-Agent': 'gflt-trace', 'X-Trace-Relay': signature},
        method='POST',
    )
    try:
        with opener(request, timeout=TIMEOUT_S) as response:
            if response.status != 200:
                return Sent('refused')
            return Sent('added', _photo_of(response.read(4096)))
    except urllib.error.HTTPError as error:
        return Sent({404: 'expired', 409: 'full'}.get(error.code, 'refused'))
    except OSError:
        return Sent('refused')


def _photo_of(body: bytes) -> int | None:
    try:
        photo = json.loads(body).get('photo')
    except (ValueError, AttributeError):
        return None
    return photo if isinstance(photo, int) and not isinstance(photo, bool) and photo > 0 else None
