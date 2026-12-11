"""Checks the short-lived trace tokens that the app's API hands out.

Format, as `api/_lib/traceToken.ts` signs it: `v1.<payload>.<signature>`, both
base64url without padding. The payload is JSON `{"exp": <unix seconds>,
"nonce": <uuid>}`, with `"scan": <scan id>` in a token for one photo of an
assistant's scan; the signature is HMAC-SHA256 over `v1.<payload>` with the
secret the two sides share. Keep the two files in step.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
from typing import NamedTuple

VERSION = 'v1'
SCAN_ID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')


class TokenError(ValueError):
    """The token is malformed, signed with another secret, or expired."""


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + '=' * (-len(text) % 4))


class Claims(NamedTuple):
    nonce: str
    exp: float
    scan: str | None


def verify(token: str, secret: str, now: float) -> tuple[str, float]:
    """The token's nonce and expiry, once its signature and expiry check out."""
    claims = verify_claims(token, secret, now)
    return claims.nonce, claims.exp


def verify_claims(token: str, secret: str, now: float) -> Claims:
    """The token's claims, once its signature and expiry check out."""
    parts = token.split('.')
    if len(parts) != 3 or parts[0] != VERSION:
        raise TokenError('malformed token')
    signed = f'{parts[0]}.{parts[1]}'
    expected = _b64(hmac.new(secret.encode(), signed.encode(), hashlib.sha256).digest())
    # compare_digest raises TypeError for a str that is not ASCII.
    if not parts[2].isascii() or not hmac.compare_digest(expected, parts[2]):
        raise TokenError('bad signature')
    try:
        claims = json.loads(_unb64(parts[1]))
        exp, nonce = claims['exp'], claims['nonce']
    except (ValueError, KeyError, TypeError) as error:
        raise TokenError('malformed payload') from error
    if not isinstance(nonce, str) or not nonce:
        raise TokenError('malformed payload')
    scan = claims.get('scan')
    if 'scan' in claims and not (isinstance(scan, str) and SCAN_ID.fullmatch(scan)):
        raise TokenError('malformed payload')
    if not isinstance(exp, (int, float)) or isinstance(exp, bool) or now >= exp:
        raise TokenError('expired')
    return Claims(nonce, float(exp), scan)


class SpentNonces:
    """Nonces already used, each kept until its token expires, so a token
    starts one trace. Per process: with several workers a token could start
    one trace in each, which still bounds the spend per token."""

    def __init__(self) -> None:
        self._until: dict[str, float] = {}

    def spend(self, nonce: str, exp: float, now: float) -> bool:
        """Records the nonce; False when it was already spent."""
        for old in [n for n, until in self._until.items() if until <= now]:
            del self._until[old]
        if nonce in self._until:
            return False
        self._until[nonce] = exp
        return True
