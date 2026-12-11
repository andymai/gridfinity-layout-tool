import io
import json
import urllib.error

import pytest
from PIL import Image

from trace_service import overlay, relay

SCAN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'


def close(colour, expected, tolerance=40):
    return all(abs(a - b) <= tolerance for a, b in zip(colour, expected))


def test_draws_each_trace_on_the_photo_in_its_own_colour():
    photo = Image.new('RGB', (200, 150), (128, 128, 128))
    square = {'points': [[40, 40], [100, 40], [100, 100], [40, 100]], 'trace': 1}
    skipped = {'points': [[5, 120], [30, 120], [30, 140]], 'trace': None}
    other = {'points': [[130, 60], [180, 60], [180, 120]], 'trace': 2}

    picture = Image.open(io.BytesIO(overlay.overlay_jpeg(photo, [square, skipped, other], photo_number=3)))

    assert picture.format == 'JPEG' and picture.size == photo.size
    assert close(picture.getpixel((70, 100)), overlay.COLOURS[0])
    assert close(picture.getpixel((155, 60)), overlay.COLOURS[1])
    # A tool that read_photo_scan skips has no line, and the photo is dimmed under the rest.
    assert close(picture.getpixel((17, 120)), (83, 83, 83), tolerance=12)


SECRET = 'parity-secret'
# The same literal sits in api/_lib/traceToken.test.ts: if either side changes
# the format, one of the two tests fails.
PARITY_RELAY = 'v1.1700000300.2lxY16Xffpn3yTBkpen9G92_wli6yAkMR2vKyyAv0jo'


def test_signs_the_scan_the_outlines_and_the_expiry():
    assert relay.relay_signature(SECRET, SCAN, '<svg/>', 1_700_000_300) == PARITY_RELAY
    assert relay.relay_signature(SECRET, SCAN, '<svg />', 1_700_000_300) != PARITY_RELAY
    assert relay.relay_signature('other', SCAN, '<svg/>', 1_700_000_300) != PARITY_RELAY


class Answer:
    def __init__(self, status, body=b'{"ok":true}'):
        self.status = status
        self.body = body

    def read(self, _most):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def test_posts_the_outlines_to_the_scan_as_the_phone_does():
    seen = []

    def opener(request, timeout):
        seen.append((request.full_url, request.get_method(), json.loads(request.data), timeout, request.get_header('X-trace-relay')))
        return Answer(200, b'{"ok":true,"photo":3}')

    sent = relay.send_outlines('https://app.example', SCAN, '<svg/>', SECRET, opener, now=lambda: 1_700_000_180.5)
    assert sent == relay.Sent('added', 3)
    assert seen == [(f'https://app.example/api/scan-session/{SCAN}', 'POST', {'svg': '<svg/>'}, relay.TIMEOUT_S, PARITY_RELAY)]


@pytest.mark.parametrize('body', [b'{"ok":true}', b'not json', b'[]', b'{"photo":0}', b'{"photo":true}', b'{"photo":"2"}'])
def test_a_photo_number_the_app_does_not_give_is_none(body):
    sent = relay.send_outlines('https://app.example', SCAN, '<svg/>', SECRET, lambda request, timeout: Answer(200, body))
    assert sent == relay.Sent('added', None)


@pytest.mark.parametrize(('code', 'sent'), [(404, 'expired'), (409, 'full'), (413, 'refused'), (429, 'refused')])
def test_reads_why_the_scan_did_not_take_them(code, sent):
    def opener(request, timeout):
        raise urllib.error.HTTPError(request.full_url, code, 'no', {}, None)

    assert relay.send_outlines('https://app.example', SCAN, '<svg/>', SECRET, opener) == relay.Sent(sent)


def test_a_network_failure_is_a_refusal():
    def opener(request, timeout):
        raise urllib.error.URLError('down')

    assert relay.send_outlines('https://app.example', SCAN, '<svg/>', SECRET, opener) == relay.Sent('refused')
