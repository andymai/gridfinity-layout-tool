# trace service

Traces tools in a photo on a GPU, for the scan's server mode. SAM 3 finds each
tool from a concept prompt, and BiRefNet_HR traces each one on a crop of the
full-resolution photo. The browser keeps its own size reference and its own
finishing tail; this service only returns outlines.

Nothing here is deployed yet. The app calls it from `traceAll` in
`src/shared/scanReview/scanFlow.ts` while the `server_trace` Labs flag is on,
through `outlinesFromServer` in `serverTrace.ts`, and traces on the device when
it cannot.

## Contract

- **In:** the photo as taken, an optional search region (the sheet the browser
  found) and optional hint boxes (the browser's colour-pass shapes), both in
  photo pixels after EXIF orientation.
- **Out:** each tool's outline and holes in photo pixels, with its source:
  `detected` (SAM 3) or `hint` (a browser box that no detection covered).
- The photo is decoded in memory and never stored.
- A photo over 50 MP, more than 32 hints, a hint outside the photo, or a region
  that is not a simple polygon of 3 to 64 points is refused.

## HTTP

`server.py`: `POST /trace` with `Authorization: Bearer <token>` and a multipart
body of `photo`, and optional `region` and `hints` as JSON. A token comes from
the app's `POST /api/trace-token` and lasts 10 minutes; `tokens.py` checks it
with the secret the two share (format in its docstring, kept in step with
`api/_lib/traceToken.ts`). A token starts one trace: `SpentNonces` keeps each
nonce until its token expires, per process.

`TokenGate` checks every POST, whatever its path, and marks the request; the
endpoint refuses a request without the mark, so one that misses the gate fails
closed. The gate runs before FastAPI reads the body, so an unauthenticated client
uploads nothing: no `Content-Length`: 411; over 30 MB declared or streamed: 413;
missing, bad, expired or spent token: 401. Then bad input or not an image: 422.

With `Accept: text/event-stream`, `POST /trace` streams one server-sent event
per step as `trace_steps` runs, each a JSON step: `started`, `found` (the boxes
to trace), one `traced` for each box (its tool, or null), then `done` with the
whole result. Input is checked before the stream begins. If the trace fails
after the stream begins, the service sends an `error` step and closes the
stream. Without that header, the reply is the result as one JSON.

`create_app` takes the store that keeps each token to one trace. By default it
is per process; `modal_app.py` passes a Modal Dict that every container shares.
If the store fails, the gate answers 503 rather than let a token trace twice.

`GET /warm` with the same token returns 204 and wakes a container, so the app
can send it when a scan opens. It checks the token without spending it, so the
token then carries the photo.

`POST /photo` takes an assistant's photo for its scan. Its token carries a
`scan` claim, and a token without one gets 403. The service runs the app's own
trace steps around the model pass, as the scan page runs them in the browser.
`finish.py` runs them in Node from `finish.mjs`, which
`pnpm run build:trace-finish` bundles from `scripts/trace-finish.ts`.

Then `relay.py` sends the outlines to `POST /api/scan-session/<scan>`, with an
`X-Trace-Relay` signature that the app checks. The answer is a JPEG of the
outlines on the photo, each named as `read_photo_scan` names its trace, and
`X-Scan-Photo: p<n>`. The photo stays in memory, and only the outlines leave.
The form takes `cardLongMm` and `cardShortMm` together, and `keepHoles`.

Environment: `TRACE_TOKEN_SECRET` (required), `TRACE_ALLOWED_ORIGINS` (the
app's origins, comma-separated, for CORS) and `TRACE_APP_ORIGIN` (the app that
`/photo` sends outlines to; without it, `/photo` answers 503). `TRACE_NODE`
names a Node binary in place of the wheel's or the `PATH`'s.

## Run

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r pyproject.toml --all-extras
.venv/bin/python -m trace_service.cli photo.jpg --region '[[x, y], ...]' > out.json
TRACE_TOKEN_SECRET=dev TRACE_ALLOWED_ORIGINS=http://localhost:5173 .venv/bin/uvicorn trace_service.server:app --port 8077
.venv/bin/python -m pytest -q                               # CPU tests
TRACE_GPU_PHOTO=photo.jpg .venv/bin/python -m pytest -q    # and the models
```

## Deploy

`modal_app.py` runs the service as a Modal Server: an L4 for each container,
or an A10 or L40S when no L4 is free, scaled to zero after 120 s idle. An
open scan pings `/warm` about every 80 s, so its GPU stays up for the next
photo until the photo's token runs out. A
Server's requests pass through Modal without being written to disk, which the
privacy docs rely on; a web Function's inputs are kept for up to 7 days. Its
image pins the versions the bench measured and holds both models at their
pinned revisions. A GPU memory
snapshot taken after a warm-up pass brings a cold start to about 10 s once
Modal has snapshots for the GPU type. With no container up, Modal's proxy
answers 503 without CORS headers, so the browser sees a network error, and the
app polls `/warm` until the service answers. `modal.Server.from_name('gflt-trace',
'Trace').get_url()` prints the URL that `TRACE_SERVER_URL` takes.

```bash
pnpm run build:trace-finish    # from the repo root; the deploy refuses to start without it
modal deploy modal_app.py      # from this folder, as app gflt-trace
```

It needs two Modal secrets, created by hand. `huggingface` holds `HF_TOKEN`
for the gated SAM 3 weights, and only the image step that downloads them reads
it. That step runs again when `trace_service/weights.py` or a package version
changes, not when the rest of the source or `modal_app.py` does. `gflt-trace`
holds `TRACE_TOKEN_SECRET`, `TRACE_ALLOWED_ORIGINS` and, for `/photo`,
`TRACE_APP_ORIGIN`. `TRACE_MODAL_APP` and
`TRACE_MODAL_SECRET` deploy another copy under other names.

CI runs the CPU tests only (`Integration Tests` in `ci.yml`), with the core, server
and test dependencies. Everything but `models.py` must import without torch:
`models.py` imports it inside each function.

## Models

| Model                    | Licence          | Notes                                                                                                                      |
| ------------------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `facebook/sam3`          | Meta SAM License | Gated: the host's Hugging Face token must belong to an account that accepted it.                                           |
| `ZhengPeng7/BiRefNet_HR` | MIT              | Runs remote code, so `weights.py` pins the revision whose code was read. Bump it only after reading the new `birefnet.py`. |
