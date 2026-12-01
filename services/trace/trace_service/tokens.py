"""Checks the short-lived trace tokens that the app's API hands out.

Format, as `api/lib/traceToken.ts` signs it: `v1.<payload>.<signature>`, both
base64url without padding. The payload is JSON `{"exp": <unix seconds>,
"nonce": <uuid>}`; the signature is HMAC-SHA256 over `v1.<payload>` with the
secret the two sides share. Keep the two files in step.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json

VERSION = 'v1'


class TokenError(ValueError):
    """The token is malformed, signed with another secret, or expired."""


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + '=' * (-len(text) % 4))


def verify(token: str, secret: str, now: float) -> None:
    parts = token.split('.')
    if len(parts) != 3 or parts[0] != VERSION:
        raise TokenError('malformed token')
    signed = f'{parts[0]}.{parts[1]}'
    expected = _b64(hmac.new(secret.encode(), signed.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(expected, parts[2]):
        raise TokenError('bad signature')
    try:
        exp = json.loads(_unb64(parts[1]))['exp']
    except (ValueError, KeyError, TypeError) as error:
        raise TokenError('malformed payload') from error
    if not isinstance(exp, (int, float)) or isinstance(exp, bool) or now >= exp:
        raise TokenError('expired')
