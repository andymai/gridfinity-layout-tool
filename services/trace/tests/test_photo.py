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

from trace_service import finish, pipeline, relay, server

SECRET = 'test-secret'
APP = 'https://app.example'
SCAN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><path d="M0 0 L20 0 L20 10 Z"/></svg>'
TOOL = {'points': [[10, 10], [60, 10], [60, 30], [10, 30]], 'long': 50, 'short': 20, 'trace': 1}


def token(scan=SCAN):
    claims = {'exp': time.time() + 300, 'nonce': str(uuid.uuid4()), **({'scan': scan} if scan else {})}
    b64 = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b'=').decode()
    signed = f'v1.{b64}'
    sig = hmac.new(SECRET.encode(), signed.encode(), hashlib.sha256).digest()
    return f"{signed}.{base64.urlsafe_b64encode(sig).rstrip(b'=').decode()}"


def jpeg(width=1600, height=1200):
    buf = io.BytesIO()
    Image.new('RGB', (width, height), (200, 200, 200)).save(buf, format='JPEG')
    return buf.getvalue()


class World:
    def __init__(self):
        self.ask = {'region': None, 'hints': [[100, 100, 400, 300]]}
        self.finished = {'svg': SVG, 'units': 'mm', 'scale': 'card', 'tools': [TOOL]}
        self.steps = []
        self.traces = []
        self.sent = []
        self.answer = relay.Sent('added', 2)
        self.model_fails = False


@pytest.fixture
def world(monkeypatch):
    w = World()

    class Steps:
        def __init__(self, traced, sent, settings):
            w.steps.append({'traced': traced.size, 'sent': sent, 'settings': settings})

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def ask(self):
            return w.ask

        def finish(self, reply):
            w.steps[-1]['reply'] = reply
            if isinstance(w.finished, Exception):
                raise w.finished
            return w.finished

    def trace_steps(image, region, hints):
        if w.model_fails:
            raise RuntimeError('the GPU fell over')
        w.traces.append((image.size, region, hints))
        yield {'type': 'done', 'result': pipeline.TraceResult(width=image.width, height=image.height, tools=[])}

    def send_outlines(origin, scan, svg, secret):
        w.sent.append((origin, scan, svg, secret))
        return w.answer

    monkeypatch.setattr(finish, 'NodeSteps', Steps)
    monkeypatch.setattr(server, 'trace_steps', trace_steps)
    monkeypatch.setattr(relay, 'send_outlines', send_outlines)
    w.client = TestClient(server.create_app(SECRET, [], app_origin=APP))
    return w


def upload(client, auth, photo=None, **fields):
    files = {'photo': ('p.jpg', photo if photo is not None else jpeg(), 'image/jpeg')}
    return client.post('/photo', headers={'Authorization': f'Bearer {auth}'}, files=files, data=fields)


def test_traces_the_photo_into_its_scan_and_answers_with_a_picture(world):
    res = upload(world.client, token(), cardLongMm='85.6', cardShortMm='53.98', keepHoles='true')

    assert res.status_code == 200
    assert res.headers['content-type'] == 'image/jpeg'
    assert res.headers['x-scan-photo'] == 'p2'
    assert Image.open(io.BytesIO(res.content)).size == (1280, 960)
    assert world.steps == [
        {
            'traced': (1280, 960),
            'sent': (1600, 1200),
            'settings': {'card': {'longMm': 85.6, 'shortMm': 53.98}, 'keepHoles': True},
            'reply': {'width': 1600, 'height': 1200, 'tools': [], 'ms': 0, 'refiner_revision': pipeline.models.BIREFNET_REVISION},
        }
    ]
    assert world.traces == [((1600, 1200), None, [(100.0, 100.0, 400.0, 300.0)])]
    assert world.sent == [(APP, SCAN, SVG, SECRET)]


def test_sends_a_large_photo_to_the_model_at_most_4096_pixels_long():
    big = Image.new('RGB', (6000, 4000))
    assert finish.sent_copy(big).size == (4096, 2731)
    assert finish.trace_copy(big).size == (1280, 853)


def test_a_photo_that_the_steps_keep_on_the_colour_pass_skips_the_model(world):
    world.ask = None
    assert upload(world.client, token()).status_code == 200
    assert world.traces == [] and world.steps[0]['reply'] is None


def test_keeps_the_colour_pass_when_the_model_pass_fails(world):
    world.model_fails = True
    assert upload(world.client, token()).status_code == 200
    assert world.steps[0]['reply'] is None and len(world.sent) == 1


def test_refuses_a_token_for_the_trace_alone(world):
    res = upload(world.client, token(scan=None))
    assert res.status_code == 403
    assert world.steps == [] and world.sent == []


def test_is_off_without_the_app_to_send_outlines_to(world):
    client = TestClient(server.create_app(SECRET, []))
    assert upload(client, token()).status_code == 503


@pytest.mark.parametrize(
    'fields',
    [
        {'cardLongMm': '85.6'},
        {'cardLongMm': 'wide', 'cardShortMm': '50'},
        {'cardLongMm': '50', 'cardShortMm': '60'},
        {'cardLongMm': '400', 'cardShortMm': '50'},
        {'cardLongMm': 'nan', 'cardShortMm': 'nan'},
        {'keepHoles': 'yes'},
    ],
)
def test_refuses_settings_the_steps_do_not_take(world, fields):
    assert upload(world.client, token(), **fields).status_code == 422
    assert world.steps == []


def test_refuses_a_file_that_is_no_photo(world):
    assert upload(world.client, token(), photo=b'not a photo').status_code == 422


def test_sends_nothing_for_a_photo_with_no_tool(world):
    world.finished = 'none'
    res = upload(world.client, token())
    assert res.status_code == 422 and 'no tool' in res.json()['detail']
    assert world.sent == []


@pytest.mark.parametrize('finished', [None, finish.FinishError('the steps broke')])
def test_steps_that_fail_are_a_server_error(world, finished):
    world.finished = finished
    assert upload(world.client, token()).status_code == 500
    assert world.sent == []


@pytest.mark.parametrize(('status', 'code'), [('expired', 404), ('full', 409), ('refused', 502)])
def test_tells_why_the_scan_did_not_take_the_outlines(world, status, code):
    world.answer = relay.Sent(status)
    assert upload(world.client, token()).status_code == code


def test_a_photo_number_the_app_does_not_give_leaves_the_header_out(world):
    world.answer = relay.Sent('added')
    res = upload(world.client, token())
    assert res.status_code == 200 and 'x-scan-photo' not in res.headers


@pytest.mark.skipif(not finish.FINISH_SCRIPT.exists(), reason='build it with pnpm run build:trace-finish')
def test_runs_the_steps_of_the_app(monkeypatch):
    sent = []

    def trace_steps(image, region, hints):
        outline = [(400.0, 400.0), (1200.0, 400.0), (1200.0, 640.0), (400.0, 640.0)]
        tool = pipeline.TracedTool(outline=outline, holes=[], source='detected')
        yield {'type': 'done', 'result': pipeline.TraceResult(width=image.width, height=image.height, tools=[tool])}

    monkeypatch.setattr(server, 'trace_steps', trace_steps)
    monkeypatch.setattr(relay, 'send_outlines', lambda *args: sent.append(args) or relay.Sent('added', 1))
    client = TestClient(server.create_app(SECRET, [], app_origin=APP))

    res = upload(client, token())

    assert res.status_code == 200 and res.headers['x-scan-photo'] == 'p1'
    (_origin, _scan, svg, _secret), = sent
    assert svg.count('<path') == 1
