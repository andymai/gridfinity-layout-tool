import asyncio
import base64
import hashlib
import hmac
import io
import json
import threading
import time
import uuid

import httpx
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

    def fake_steps(image, region, hints):
        # The real input checks, so the server tests see the pipeline's refusals.
        pipeline.check_inputs(image.width, image.height, region, hints)
        calls.append((image.size, region, hints))
        tool = pipeline.TracedTool(outline=[(1.0, 1.0), (9.0, 1.0), (9.0, 9.0)], holes=[], source='detected')
        yield {'type': 'found', 'boxes': [[1.0, 1.0, 9.0, 9.0], [20.0, 1.0, 30.0, 9.0]]}
        yield {'type': 'traced', 'index': 0, 'count': 2, 'tool': tool}
        yield {'type': 'traced', 'index': 1, 'count': 2, 'tool': None}
        yield {'type': 'done', 'result': pipeline.TraceResult(width=image.width, height=image.height, tools=[tool])}

    monkeypatch.setattr(server, 'trace_steps', fake_steps)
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


def test_stops_reading_a_body_that_runs_past_its_declared_length(client, monkeypatch):
    # The client declares a small body, then streams more than the limit.
    monkeypatch.setattr(server, 'MAX_UPLOAD_BYTES', 1000)
    app = server.create_app(SECRET, [ORIGIN])
    head = b'--b\r\nContent-Disposition: form-data; name="photo"; filename="p.jpg"\r\n\r\n'
    chunks = [head, b'x' * 600, b'x' * 600, b'x' * 600, b'\r\n--b--\r\n']
    headers = [
        (b'content-type', b'multipart/form-data; boundary=b'),
        (b'content-length', b'100'),
        (b'authorization', f'Bearer {token()}'.encode()),
    ]
    status, reads = raw_request(app, headers, chunks)
    assert status == 413
    # The third read crosses the limit; the endpoint's own check would read all five.
    assert reads == 3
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


@pytest.mark.parametrize(
    'fields',
    [
        {'region': '[[0, 0], [1, 1]]'},
        {'region': '[[0, 0], [40, 30], [40, 0], [0, 30]]'},
        {'hints': '[[0, 0, 99, 99]]'},
        {'region': '[[NaN, 0], [40, 0], [40, 30]]'},
        {'region': '[[1' + '0' * 400 + ', 0], [40, 0], [40, 30]]'},
    ],
)
def test_refuses_input_the_pipeline_rejects(client, fields):
    res = post(client, token(), **fields)
    assert res.status_code == 422
    assert client.calls == []


def test_refuses_a_decompression_bomb_as_bad_input(client, monkeypatch):
    monkeypatch.setattr(Image, 'MAX_IMAGE_PIXELS', 100)
    res = post(client, token())
    assert res.status_code == 422
    assert res.json()['detail'] == 'photo too large'


def test_a_fault_in_the_trace_is_a_server_error_not_bad_input(monkeypatch):
    def broken(image, region, hints):
        raise OSError('model weights missing')
        yield  # a generator, as trace_steps is

    monkeypatch.setattr(server, 'trace_steps', broken)
    c = TestClient(server.create_app(SECRET, [ORIGIN]), raise_server_exceptions=False)
    assert post(c, token()).status_code == 500


def test_refuses_a_token_that_is_not_ascii():
    app = server.create_app(SECRET, [ORIGIN])
    status, reads = raw_request(app, [(b'content-length', b'10'), (b'authorization', b'Bearer v1.e30.\xe9')], [b'x'])
    assert status == 401 and reads == 0


def test_warm_checks_the_token_without_spending_it(client):
    t = token()
    warm = client.get('/warm', headers={'Authorization': f'Bearer {t}'})
    assert warm.status_code == 204
    assert post(client, t).status_code == 200


def test_a_token_wakes_the_server_once_a_minute(client, monkeypatch):
    t = token()
    headers = {'Authorization': f'Bearer {t}'}
    start = (time.time() // 60) * 60
    monkeypatch.setattr(time, 'time', lambda: start + 1)
    assert client.get('/warm', headers=headers).status_code == 204
    monkeypatch.setattr(time, 'time', lambda: start + 59)
    again = client.get('/warm', headers=headers)
    assert again.status_code == 401
    assert 'already woke' in again.json()['detail']
    monkeypatch.setattr(time, 'time', lambda: start + 61)
    assert client.get('/warm', headers=headers).status_code == 204
    # It still carries its photo.
    assert post(client, t).status_code == 200


def test_warm_refuses_when_the_shared_store_is_down():
    class Down:
        def spend(self, nonce, exp, now):
            raise ConnectionError('store unreachable')

    c = TestClient(server.create_app(SECRET, [ORIGIN], Down()))
    assert c.get('/warm', headers={'Authorization': f'Bearer {token()}'}).status_code == 503


@pytest.mark.parametrize(
    'request_reply',
    [
        lambda c: post(c, token()),
        lambda c: stream(c, token()),
        lambda c: post(c, 'nonsense'),
        lambda c: c.get('/warm', headers={'Authorization': f'Bearer {token()}'}),
    ],
    ids=['trace', 'stream', 'refused', 'warm'],
)
def test_marks_every_reply_private(client, request_reply):
    res = request_reply(client)
    assert res.headers['cache-control'] == 'no-store'
    assert res.headers['x-content-type-options'] == 'nosniff'


def test_marks_a_preflight_and_a_server_error_private(monkeypatch):
    def broken(image, region, hints):
        raise RuntimeError('CUDA out of memory')
        yield  # pragma: no cover

    monkeypatch.setattr(server, 'trace_steps', broken)
    c = TestClient(server.create_app(SECRET, [ORIGIN]), raise_server_exceptions=False)
    preflight = c.options(
        '/trace', headers={'Origin': ORIGIN, 'Access-Control-Request-Method': 'POST'}
    )
    failed = post(c, token())
    assert failed.status_code == 500
    for res in (preflight, failed):
        assert res.headers['cache-control'] == 'no-store'
        assert res.headers['x-content-type-options'] == 'nosniff'


@pytest.mark.parametrize('auth', [None, 'nonsense', token(secret='other'), token(exp=time.time() - 1)])
def test_warm_refuses_a_missing_bad_or_expired_token(client, auth):
    headers = {'Authorization': f'Bearer {auth}'} if auth is not None else {}
    assert client.get('/warm', headers=headers).status_code == 401


def events(res):
    return [json.loads(block.removeprefix('data: ')) for block in res.text.split('\n\n') if block]


def stream(client, auth, **fields):
    files = {'photo': ('p.jpg', jpeg(), 'image/jpeg')}
    headers = {'Authorization': f'Bearer {auth}', 'Accept': 'text/event-stream'}
    return client.post('/trace', headers=headers, files=files, data=fields)


def test_streams_each_step_as_it_happens(client):
    res = stream(client, token())
    assert res.status_code == 200
    assert res.headers['content-type'].startswith('text/event-stream')
    steps = events(res)
    assert [s['type'] for s in steps] == ['started', 'found', 'traced', 'traced', 'done']
    assert steps[1]['boxes'] == [[1.0, 1.0, 9.0, 9.0], [20.0, 1.0, 30.0, 9.0]]
    assert steps[2]['tool']['source'] == 'detected' and steps[2]['count'] == 2
    assert steps[3]['tool'] is None
    assert steps[4]['width'] == 40 and len(steps[4]['tools']) == 1


def test_sends_each_step_before_the_trace_goes_on(monkeypatch):
    # TestClient waits for the whole reply, so this drives the ASGI app itself.
    go_on = threading.Event()

    def held(image, region, hints):
        yield {'type': 'found', 'boxes': [[1.0, 1.0, 9.0, 9.0]]}
        go_on.wait(5)
        yield {'type': 'done', 'result': pipeline.TraceResult(width=image.width, height=image.height)}

    monkeypatch.setattr(server, 'trace_steps', held)
    app = server.create_app(SECRET, [ORIGIN])
    request = httpx.Request(
        'POST',
        'http://trace.test/trace',
        headers={'Authorization': f'Bearer {token()}', 'Accept': 'text/event-stream'},
        files={'photo': ('p.jpg', jpeg(), 'image/jpeg')},
    )
    body = request.read()
    scope = {
        'type': 'http',
        'asgi': {'version': '3.0'},
        'http_version': '1.1',
        'method': 'POST',
        'scheme': 'http',
        'path': '/trace',
        'raw_path': b'/trace',
        'query_string': b'',
        'root_path': '',
        'headers': [(k.lower().encode(), v.encode()) for k, v in request.headers.items()],
        'client': ('127.0.0.1', 1),
        'server': ('trace.test', 80),
    }

    async def run():
        sent = asyncio.Queue()
        asked = False

        async def receive():
            nonlocal asked
            if asked:
                await asyncio.Event().wait()  # The client stays connected.
            asked = True
            return {'type': 'http.request', 'body': body, 'more_body': False}

        async def read(text):
            message = await asyncio.wait_for(sent.get(), 5)
            return text + message.get('body', b'').decode() if message['type'] == 'http.response.body' else text

        task = asyncio.create_task(app(scope, receive, sent.put))
        text = ''
        while '"found"' not in text:
            text = await read(text)
        before = text
        go_on.set()
        await asyncio.wait_for(task, 5)
        while not sent.empty():
            text = await read(text)
        return before, text

    before, after = asyncio.run(run())
    assert '"done"' not in before
    assert '"done"' in after


def test_ends_the_stream_with_an_error_when_the_trace_fails(monkeypatch):
    def broken(image, region, hints):
        yield {'type': 'found', 'boxes': [[1.0, 1.0, 9.0, 9.0]]}
        raise RuntimeError('CUDA out of memory')

    monkeypatch.setattr(server, 'trace_steps', broken)
    res = stream(TestClient(server.create_app(SECRET, [ORIGIN])), token())
    assert [step['type'] for step in events(res)] == ['started', 'found', 'error']


def test_refuses_bad_input_before_the_stream_begins(client):
    res = stream(client, token(), region='[[0, 0], [1, 1]]')
    assert res.status_code == 422
    assert client.calls == []


def test_a_token_shared_store_keeps_it_to_one_trace_across_containers(client):
    # `client` patches the trace, so both apps below trace without the models.
    # Two apps stand for two containers; the store is the one they share.
    class Shared:
        def __init__(self):
            self.seen = set()

        async def spend(self, nonce, exp, now):
            fresh = nonce not in self.seen
            self.seen.add(nonce)
            return fresh

    shared = Shared()
    one = TestClient(server.create_app(SECRET, [ORIGIN], shared))
    two = TestClient(server.create_app(SECRET, [ORIGIN], shared))
    t = token()
    assert post(one, t).status_code == 200
    second = post(two, t)
    assert second.status_code == 401
    assert 'already used' in second.json()['detail']


def test_refuses_when_the_shared_store_is_down():
    class Down:
        def spend(self, nonce, exp, now):
            raise ConnectionError('store unreachable')

    res = post(TestClient(server.create_app(SECRET, [ORIGIN], Down())), token())
    assert res.status_code == 503
