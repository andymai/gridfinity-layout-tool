import base64
import hashlib
import hmac
import io
import json
import time

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from trace_service import pipeline, server

SECRET = 'test-secret'
ORIGIN = 'https://app.example'


def token(secret=SECRET, exp=None):
    payload = json.dumps({'exp': exp if exp is not None else time.time() + 300, 'nonce': 'n'}).encode()
    b64 = base64.urlsafe_b64encode(payload).rstrip(b'=').decode()
    signed = f'v1.{b64}'
    sig = hmac.new(secret.encode(), signed.encode(), hashlib.sha256).digest()
    return f"{signed}.{base64.urlsafe_b64encode(sig).rstrip(b'=').decode()}"


def jpeg(width=40, height=30):
    buf = io.BytesIO()
    Image.new('RGB', (width, height), (200, 200, 200)).save(buf, format='JPEG')
    return buf.getvalue()


@pytest.fixture
def client(monkeypatch):
    calls = []

    def fake_trace(image, region, hints):
        calls.append((image.size, region, hints))
        return pipeline.TraceResult(
            width=image.width,
            height=image.height,
            tools=[pipeline.TracedTool(outline=[(1.0, 1.0), (9.0, 1.0), (9.0, 9.0)], holes=[], source='detected')],
        )

    monkeypatch.setattr(server, 'trace', fake_trace)
    c = TestClient(server.create_app(SECRET, [ORIGIN]))
    c.calls = calls
    return c


def post(client, auth=None, photo=None, **fields):
    headers = {'Authorization': f'Bearer {auth}'} if auth is not None else {}
    files = {'photo': ('p.jpg', photo if photo is not None else jpeg(), 'image/jpeg')}
    return client.post('/trace', headers=headers, files=files, data=fields)


def test_traces_with_a_valid_token(client):
    res = post(client, token(), region='[[0, 0], [40, 0], [40, 30], [0, 30]]', hints='[[1, 1, 9, 9]]')
    assert res.status_code == 200
    body = res.json()
    assert body['width'] == 40 and body['tools'][0]['source'] == 'detected'
    assert client.calls == [((40, 30), [(0.0, 0.0), (40.0, 0.0), (40.0, 30.0), (0.0, 30.0)], [(1.0, 1.0, 9.0, 9.0)])]


@pytest.mark.parametrize('auth', [None, 'nonsense', token(secret='other'), token(exp=time.time() - 1)])
def test_refuses_a_missing_bad_or_expired_token(client, auth):
    assert post(client, auth).status_code == 401
    assert client.calls == []


def test_refuses_an_oversized_upload(client, monkeypatch):
    monkeypatch.setattr(server, 'MAX_UPLOAD_BYTES', 100)
    assert post(client, token()).status_code == 413


def test_refuses_a_bad_region_and_a_file_that_is_no_image(client):
    assert post(client, token(), region='[["1", 2]]').status_code == 422
    assert post(client, token(), photo=b'not an image').status_code == 422


def test_lets_the_app_s_origin_call_it_from_a_browser(client):
    res = client.options(
        '/trace',
        headers={'Origin': ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization'},
    )
    assert res.headers.get('access-control-allow-origin') == ORIGIN
