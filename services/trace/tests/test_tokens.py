import base64
import json

import pytest

from trace_service import tokens

# The same literal sits in api/_lib/traceToken.test.ts: if either side changes
# the format, one of the two tests fails.
PARITY_TOKEN = (
    'v1.eyJleHAiOjE3MDAwMDAzMDAsIm5vbmNlIjoiMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAwIn0'
    '.zbqGY4j0XbiNeiCzkbmLluXiWah1cRGreN30KzdhT9w'
)
NOW = 1_700_000_000


def test_verifies_the_token_the_api_signs():
    assert tokens.verify(PARITY_TOKEN, 'parity-secret', NOW) == (
        '00000000-0000-4000-8000-000000000000',
        1_700_000_300.0,
    )


def test_refuses_it_once_it_expires():
    with pytest.raises(tokens.TokenError, match='expired'):
        tokens.verify(PARITY_TOKEN, 'parity-secret', NOW + 300)


def test_refuses_another_secret():
    with pytest.raises(tokens.TokenError, match='signature'):
        tokens.verify(PARITY_TOKEN, 'other', NOW)


def test_refuses_an_edited_payload():
    v, _, sig = PARITY_TOKEN.split('.')
    later = base64.urlsafe_b64encode(json.dumps({'exp': NOW + 99_999, 'nonce': 'x'}).encode()).rstrip(b'=').decode()
    with pytest.raises(tokens.TokenError):
        tokens.verify(f'{v}.{later}.{sig}', 'parity-secret', NOW)


@pytest.mark.parametrize('token', ['', 'v1.two', f'v2{PARITY_TOKEN[2:]}', 'a.b.c.d', f'{PARITY_TOKEN[:-1]}\u00e9'])
def test_refuses_a_malformed_token(token):
    with pytest.raises(tokens.TokenError):
        tokens.verify(token, 'parity-secret', NOW)


def test_a_nonce_spends_once_until_its_token_expires():
    spent = tokens.SpentNonces()
    assert spent.spend('a', exp=NOW + 300, now=NOW)
    assert not spent.spend('a', exp=NOW + 300, now=NOW + 100)
    assert spent.spend('b', exp=NOW + 300, now=NOW + 100)
    # Once the token has expired its nonce is dropped, and verify refuses the token anyway.
    assert spent.spend('a', exp=NOW + 900, now=NOW + 300)
