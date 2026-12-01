import base64
import json

import pytest

from trace_service import tokens

# The same literal sits in api/lib/traceToken.test.ts: if either side changes
# the format, one of the two tests fails.
PARITY_TOKEN = (
    'v1.eyJleHAiOjE3MDAwMDAzMDAsIm5vbmNlIjoiMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAwIn0'
    '.zbqGY4j0XbiNeiCzkbmLluXiWah1cRGreN30KzdhT9w'
)
NOW = 1_700_000_000


def test_verifies_the_token_the_api_signs():
    tokens.verify(PARITY_TOKEN, 'parity-secret', NOW)


def test_refuses_it_once_it_expires():
    with pytest.raises(tokens.TokenError, match='expired'):
        tokens.verify(PARITY_TOKEN, 'parity-secret', NOW + 300)


def test_refuses_another_secret():
    with pytest.raises(tokens.TokenError, match='signature'):
        tokens.verify(PARITY_TOKEN, 'other', NOW)


def test_refuses_an_edited_payload():
    v, _, sig = PARITY_TOKEN.split('.')
    later = base64.urlsafe_b64encode(json.dumps({'exp': NOW + 99_999}).encode()).rstrip(b'=').decode()
    with pytest.raises(tokens.TokenError):
        tokens.verify(f'{v}.{later}.{sig}', 'parity-secret', NOW)


@pytest.mark.parametrize('token', ['', 'v1.two', f'v2{PARITY_TOKEN[2:]}', 'a.b.c.d'])
def test_refuses_a_malformed_token(token):
    with pytest.raises(tokens.TokenError):
        tokens.verify(token, 'parity-secret', NOW)
