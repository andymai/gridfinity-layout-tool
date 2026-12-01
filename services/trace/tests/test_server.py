import base64
import hashlib
import hmac
import io
import json
import time
import uuid

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from trace_service import pipeline, server

SECRET = 'test-secret'
ORIGIN = 'https://app.example'


def token(secret=SECRET, exp=None):
    payload = json.dumps({'exp': exp if exp is not None else time.time() + 300, 'nonce': str(uuid.uuid4())}).encode()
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


def test_a_token_starts_one_trace(client):
    t = token()
    assert post(client, t).status_code == 200
    second = post(client, t)
    assert second.status_code == 401
    assert 'already used' in second.json()['detail']
    assert len(client.calls) == 1


def raw_request(app, headers, chunks):
    """Runs one POST /trace through the ASGI app; returns (status, body reads)."""
    import asyncio

    scope = {
        'type': 'http',
        'method': 'POST',
        'path': '/trace',
        'raw_path': b'/trace',
        'query_string': b'',
        'root_path': '',
        'scheme': 'http',
        'server': ('test', 80),
        'client': ('test', 1),
        'http_version': '1.1',
        'headers': headers,
    }
    sent, reads = [], []
    pending = list(chunks)

    async def receive():
        reads.append(1)
        body = pending.pop(0) if pending else b''
        return {'type': 'http.request', 'body': body, 'more_body': bool(pending)}

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    status = next(m for m in sent if m['type'] == 'http.response.start')['status']
    return status, len(reads)


@pytest.mark.parametrize(
    'headers, status',
    [
        ([(b'content-length', b'50000000'), (b'authorization', b'Bearer x')], 413),
        ([(b'content-length', b'10'), (b'authorization', b'Bearer nonsense')], 401),
        ([(b'authorization', b'Bearer nonsense')], 411),
    ],
)
def test_refuses_before_reading_any_of_the_body(headers, status):
    app = server.create_app(SECRET, [ORIGIN])
    got, reads = raw_request(app, headers, [b'x' * 10])
    assert got == status
    assert reads == 0


def test_a_bad_token_is_refused_with_cors_headers_the_browser_can_read(client):
    res = client.post('/trace', headers={'Origin': ORIGIN}, files={'photo': ('p.jpg', jpeg(), 'image/jpeg')})
    assert res.status_code == 401
    assert res.headers.get('access-control-allow-origin') == ORIGIN


def test_stops_a_body_that_runs_past_its_declared_length(client, monkeypatch):
    # A client declares a small body, then streams more than the limit.
    import asyncio

    monkeypatch.setattr(server, 'MAX_UPLOAD_BYTES', 1000)
    app = server.create_app(SECRET, [ORIGIN])
    boundary = 'b'
    chunk = (f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="p.jpg"\r\n\r\n').encode()
    chunks = [chunk, b'x' * 600, b'x' * 600, f'\r\n--{boundary}--\r\n'.encode()]
    scope = {
        'type': 'http',
        'method': 'POST',
        'path': '/trace',
        'raw_path': b'/trace',
        'query_string': b'',
        'root_path': '',
        'scheme': 'http',
        'server': ('test', 80),
        'client': ('test', 1),
        'http_version': '1.1',
        'headers': [
            (b'content-type', f'multipart/form-data; boundary={boundary}'.encode()),
            (b'content-length', b'100'),
            (b'authorization', f'Bearer {token()}'.encode()),
        ],
    }
    sent = []

    async def receive():
        body = chunks.pop(0) if chunks else b''
        return {'type': 'http.request', 'body': body, 'more_body': bool(chunks)}

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    start = next(m for m in sent if m['type'] == 'http.response.start')
    assert start['status'] == 413
    assert client.calls == []


def test_the_endpoint_fails_closed_when_a_request_misses_the_gate(client, monkeypatch):
    # A gate that lets everything through unmarked, as a mismatched route would.
    async def pass_through(self, scope, receive, send):
        await self.app(scope, receive, send)

    monkeypatch.setattr(server.TokenGate, '__call__', pass_through)
    app = server.create_app(SECRET, [ORIGIN])
    res = TestClient(app).post('/trace', files={'photo': ('p.jpg', jpeg(), 'image/jpeg')})
    assert res.status_code == 401
    assert client.calls == []


def test_the_gate_checks_a_post_to_any_path():
    app = server.create_app(SECRET, [ORIGIN])
    got, reads = raw_request(app, [(b'content-length', b'10'), (b'authorization', b'Bearer nonsense')], [b'x'])
    assert got == 401 and reads == 0
    scope_path_app = server.create_app(SECRET, [ORIGIN])
    status, _ = raw_request_at(scope_path_app, '/prefix/trace', [(b'content-length', b'10')])
    assert status == 401


def raw_request_at(app, path, headers):
    import asyncio

    scope = {
        'type': 'http', 'method': 'POST', 'path': path, 'raw_path': path.encode(), 'query_string': b'',
        'root_path': '/prefix', 'scheme': 'http', 'server': ('test', 80), 'client': ('test', 1),
        'http_version': '1.1', 'headers': headers,
    }
    sent = []

    async def receive():
        return {'type': 'http.request', 'body': b'', 'more_body': False}

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    return next(m for m in sent if m['type'] == 'http.response.start')['status'], None
