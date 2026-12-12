"""The trace service over HTTP: POST /trace with a token from the app's API,
and POST /photo with a token for one photo of an assistant's scan.

Environment:
- TRACE_TOKEN_SECRET: the secret shared with the app's API (required).
- TRACE_ALLOWED_ORIGINS: comma-separated origins allowed to call it from a
  browser, for example the app's own origin.
- TRACE_APP_ORIGIN: the app that /photo sends outlines to. Without it, /photo
  answers 503.

Run locally: uvicorn trace_service.server:app --port 8077
"""

from __future__ import annotations

import inspect
import json
import logging
import os
import time
from collections.abc import Iterator

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp
from fastapi.responses import StreamingResponse

from . import finish, overlay, photo as photo_steps, relay, tokens
from .pipeline import TraceInputError, check_inputs, finished, open_photo, parse_number_lists, trace_steps

# A phone photo with its form fields is well under this.
MAX_UPLOAD_BYTES = 30 * 1024 * 1024


class TokenGate:
    """Checks the size and the token before any of the body is read.

    FastAPI reads and spools a whole multipart body before the endpoint runs,
    so a check there would come after an unauthenticated upload. The gate
    needs a declared Content-Length within the limit, spends the token's nonce
    (one trace per token), then counts the streamed bytes in case the declared
    length was wrong.
    """

    def __init__(self, app, secret: str, spent: tokens.SpentNonces):
        self.app = app
        self.secret = secret
        self.spent = spent

    async def __call__(self, scope, receive, send):
        # Every POST, whatever its path: the router matches paths its own way
        # (root_path, slashes), so a path test here could miss the trace route.
        if scope['type'] != 'http' or scope['method'] != 'POST':
            await self.app(scope, receive, send)
            return
        headers = {k.decode('latin-1').lower(): v.decode('latin-1') for k, v in scope['headers']}
        try:
            declared = int(headers.get('content-length', ''))
        except ValueError:
            await _refuse(send, 411, 'Content-Length required')
            return
        limit = MAX_UPLOAD_BYTES
        if declared > limit:
            await _refuse(send, 413, 'photo too large')
            return
        token = headers.get('authorization', '').removeprefix('Bearer ').strip()
        now = time.time()
        try:
            nonce, exp, scan = tokens.verify_claims(token, self.secret, now)
        except tokens.TokenError as error:
            await _refuse(send, 401, str(error))
            return
        try:
            fresh = await _spend(self.spent, nonce, exp, now)
        except Exception:
            # The store that keeps tokens to one trace is down: refuse rather
            # than let a token start a second trace.
            logging.exception('nonce store failed')
            await _refuse(send, 503, 'try again later')
            return
        if not fresh:
            await _refuse(send, 401, 'token already used')
            return

        received = 0

        async def counted():
            nonlocal received
            message = await receive()
            if message['type'] == 'http.request':
                received += len(message.get('body', b''))
                if received > limit:
                    raise HTTPException(status_code=413, detail='photo too large')
            return message

        # The endpoint refuses a request without this mark, so a request that
        # reaches it any other way fails closed.
        state = scope.setdefault('state', {})
        state[GATE_PASSED] = True
        state[GATE_SCAN] = scan
        await self.app(scope, counted, send)


GATE_PASSED = 'trace_token_checked'
GATE_SCAN = 'trace_token_scan'


async def _spend(store, key: str, exp: float, now: float) -> bool:
    spent = store.spend(key, exp, now)
    return await spent if inspect.isawaitable(spent) else spent


class PrivateReplies:
    """Marks every reply as one no cache may keep, and its type as final."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            await self.app(scope, receive, send)
            return

        async def marked(message):
            if message['type'] == 'http.response.start':
                headers = [
                    (k, v)
                    for k, v in message.get('headers', [])
                    if k.lower() not in (b'cache-control', b'x-content-type-options')
                ]
                headers += [(b'cache-control', b'no-store'), (b'x-content-type-options', b'nosniff')]
                message = {**message, 'headers': headers}
            await send(message)

        await self.app(scope, receive, marked)


def require_gate(request: Request) -> None:
    if not request.scope.get('state', {}).get(GATE_PASSED):
        raise HTTPException(status_code=401, detail='token not checked')


async def _refuse(send, status: int, detail: str) -> None:
    body = json.dumps({'detail': detail}).encode()
    await send({
        'type': 'http.response.start',
        'status': status,
        'headers': [(b'content-type', b'application/json'), (b'content-length', str(len(body)).encode())],
    })
    await send({'type': 'http.response.body', 'body': body})



WARM_EVERY_S = 60

def create_app(secret: str, allowed_origins: list[str], spent=None, app_origin: str | None = None) -> ASGIApp:
    """`spent` keeps each token to one trace: by default per process; a host with
    several containers passes one they all share."""
    app = FastAPI(title='trace service', docs_url=None, redoc_url=None, openapi_url=None)
    store = spent or tokens.SpentNonces()

    # Wakes a container when a scan opens, so it is ready when the photo comes.
    # The token stays good for the photo, and wakes at most once a minute: an
    # open scan keeps its GPU up that way, and for no longer than the token's life.
    @app.get('/warm', status_code=204)
    async def warm(authorization: str | None = Header(None)) -> Response:
        token = (authorization or '').removeprefix('Bearer ').strip()
        now = time.time()
        try:
            nonce, exp = tokens.verify(token, secret, now)
        except tokens.TokenError as error:
            raise HTTPException(status_code=401, detail=str(error)) from error
        try:
            fresh = await _spend(store, f'warm:{nonce}:{int(now // WARM_EVERY_S)}', exp, now)
        except Exception as error:
            logging.exception('nonce store failed')
            raise HTTPException(status_code=503, detail='try again later') from error
        if not fresh:
            raise HTTPException(status_code=401, detail='token already woke the server this minute')
        return Response(status_code=204)

    # A plain def: FastAPI runs it in its thread pool, so the GPU work does
    # not block the event loop. The gate has already checked the token.
    @app.post('/trace', dependencies=[Depends(require_gate)])
    def post_trace(
        photo: UploadFile = File(...),
        region: str | None = Form(None),
        hints: str | None = Form(None),
        accept: str | None = Header(None),
    ):
        data = photo.file.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail='photo too large')
        try:
            area = parse_number_lists(region, 2, 'region')
            boxes = parse_number_lists(hints, 4, 'hints') or []
            image = open_photo(data)
            check_inputs(image.width, image.height, area, boxes)
        except TraceInputError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        if 'text/event-stream' in (accept or ''):
            # Server-sent events: proxies pass them through as they come.
            return StreamingResponse(
                _events(image, area, boxes),
                media_type='text/event-stream',
                headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
            )
        return finished(trace_steps(image, area, boxes)).to_json()

    # The assistant's direct upload: the photo is traced here, as the scan page
    # traces it, and only its outlines go on to the scan. The answer is a picture
    # of the outlines on the photo, for the maker to check in the chat.
    @app.post('/photo', dependencies=[Depends(require_gate)])
    def post_photo(
        request: Request,
        photo: UploadFile = File(...),
        card_long_mm: str | None = Form(None, alias='cardLongMm'),
        card_short_mm: str | None = Form(None, alias='cardShortMm'),
        keep_holes: str | None = Form(None, alias='keepHoles'),
    ) -> Response:
        scan = request.scope.get('state', {}).get(GATE_SCAN)
        if scan is None:
            raise HTTPException(status_code=403, detail='this token is not for a photo of a scan')
        if not app_origin:
            raise HTTPException(status_code=503, detail='photo uploads are off')
        data = photo.file.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail='photo too large')
        try:
            settings = photo_steps.settings_of(card_long_mm, card_short_mm, keep_holes)
            image = open_photo(data)
        except TraceInputError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        try:
            traced = photo_steps.trace_photo(image, settings, trace_steps)
        except finish.FinishError as error:
            logging.exception('trace steps failed')
            raise HTTPException(status_code=500, detail='the trace failed') from error
        if traced.finished is None:
            raise HTTPException(status_code=500, detail='the trace failed')
        if traced.finished == 'none':
            raise HTTPException(status_code=422, detail='found no tool in the photo')
        sent = relay.send_outlines(app_origin, scan, traced.finished['svg'], secret)
        if sent.status != 'added':
            code, detail = RELAY_REFUSALS[sent.status]
            raise HTTPException(status_code=code, detail=detail)
        picture = overlay.overlay_jpeg(traced.picture, traced.finished['tools'], sent.photo)
        headers = {'X-Scan-Photo': f'p{sent.photo}'} if sent.photo is not None else {}
        return Response(picture, media_type='image/jpeg', headers=headers)

    # Added last, so CORS wraps the gate and its refusals carry CORS headers.
    app.add_middleware(TokenGate, secret=secret, spent=store)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_methods=['GET', 'POST'],
        allow_headers=['Authorization'],
    )
    # Outside FastAPI's own layers, so a CORS preflight and a 500 are marked too.
    return PrivateReplies(app)


RELAY_REFUSALS = {
    'expired': (404, 'the scan expired'),
    'full': (409, 'the scan holds as many photos as it takes'),
    'refused': (502, 'the app did not take the outlines'),
}


def _events(image, area, boxes) -> Iterator[str]:
    """The trace's steps as server-sent events, one JSON step in each, for a
    client that shows them as they come. The input was checked before the
    stream began, so a failure here is the server's: it ends the stream with an
    `error` step."""
    yield _event({'type': 'started'})
    try:
        for step in trace_steps(image, area, boxes):
            if step['type'] == 'traced':
                tool = step['tool']
                step = {**step, 'tool': tool and {'outline': tool.outline, 'holes': tool.holes, 'source': tool.source}}
            elif step['type'] == 'done':
                step = {'type': 'done', **step['result'].to_json()}
            yield _event(step)
    except Exception:
        logging.exception('trace failed')
        yield _event({'type': 'error'})


def _event(step: dict) -> str:
    return f"data: {json.dumps(step, separators=(',', ':'))}\n\n"


def app_from_env(spent=None) -> ASGIApp:
    secret = os.environ.get('TRACE_TOKEN_SECRET', '')
    if not secret:
        raise RuntimeError('TRACE_TOKEN_SECRET is not set')
    origins = [o.strip() for o in os.environ.get('TRACE_ALLOWED_ORIGINS', '').split(',') if o.strip()]
    app_origin = os.environ.get('TRACE_APP_ORIGIN', '').strip().rstrip('/') or None
    return create_app(secret, origins, spent, app_origin)


def __getattr__(name: str):
    # `uvicorn trace_service.server:app` builds the app from the environment
    # only when it is asked for, so tests import this module without a secret.
    if name == 'app':
        return app_from_env()
    raise AttributeError(name)
