"""The trace service over HTTP: POST /trace with a token from the app's API.

Environment:
- TRACE_TOKEN_SECRET: the secret shared with the app's API (required).
- TRACE_ALLOWED_ORIGINS: comma-separated origins allowed to call it from a
  browser, for example the app's own origin.

Run locally: uvicorn trace_service.server:app --port 8077
"""

from __future__ import annotations

import os
import time

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from . import tokens
from .pipeline import TraceInputError, open_photo, parse_number_lists, trace

# A phone photo is well under this; a larger upload is refused before decoding.
MAX_UPLOAD_BYTES = 30 * 1024 * 1024


def create_app(secret: str, allowed_origins: list[str]) -> FastAPI:
    app = FastAPI(title='trace service', docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_methods=['POST'],
        allow_headers=['Authorization'],
    )

    # A plain def: FastAPI runs it in its thread pool, so the GPU work does
    # not block the event loop.
    @app.post('/trace')
    def post_trace(
        photo: UploadFile = File(...),
        region: str | None = Form(None),
        hints: str | None = Form(None),
        authorization: str | None = Header(None),
    ):
        token = (authorization or '').removeprefix('Bearer ').strip()
        try:
            tokens.verify(token, secret, time.time())
        except tokens.TokenError as error:
            raise HTTPException(status_code=401, detail=str(error)) from error
        data = photo.file.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail='photo too large')
        try:
            area = parse_number_lists(region, 2, 'region')
            boxes = parse_number_lists(hints, 4, 'hints') or []
            result = trace(open_photo(data), area, boxes)
        except TraceInputError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        except OSError as error:
            # Pillow raises this for bytes that are not an image it can read.
            raise HTTPException(status_code=422, detail='not a readable image') from error
        return result.to_json()

    return app


def _app_from_env() -> FastAPI:
    secret = os.environ.get('TRACE_TOKEN_SECRET', '')
    if not secret:
        raise RuntimeError('TRACE_TOKEN_SECRET is not set')
    origins = [o.strip() for o in os.environ.get('TRACE_ALLOWED_ORIGINS', '').split(',') if o.strip()]
    return create_app(secret, origins)


def __getattr__(name: str):
    # `uvicorn trace_service.server:app` builds the app from the environment
    # only when it is asked for, so tests import this module without a secret.
    if name == 'app':
        return _app_from_env()
    raise AttributeError(name)
