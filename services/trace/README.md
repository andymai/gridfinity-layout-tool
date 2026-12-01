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
the app's `POST /api/trace-token` and lasts 5 minutes; `tokens.py` checks it
with the secret the two share (format in its docstring, kept in step with
`api/lib/traceToken.ts`). A token starts one trace: `SpentNonces` keeps each
nonce until its token expires, per process.

`TokenGate` checks every POST, whatever its path, and marks the request; the
endpoint refuses a request without the mark, so one that misses the gate fails
closed. The gate runs before FastAPI reads the body, so an unauthenticated client
uploads nothing: no `Content-Length`: 411; over 30 MB declared or streamed: 413;
missing, bad, expired or spent token: 401. Then bad input or not an image: 422.

Environment: `TRACE_TOKEN_SECRET` (required) and `TRACE_ALLOWED_ORIGINS` (the
app's origins, comma-separated, for CORS).

## Run

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r pyproject.toml --all-extras
.venv/bin/python -m trace_service.cli photo.jpg --region '[[x, y], ...]' > out.json
TRACE_TOKEN_SECRET=dev TRACE_ALLOWED_ORIGINS=http://localhost:5173 .venv/bin/uvicorn trace_service.server:app --port 8077
.venv/bin/python -m pytest -q                               # CPU tests
TRACE_GPU_PHOTO=photo.jpg .venv/bin/python -m pytest -q    # and the models
```

CI runs the CPU tests only (`Trace service` in `ci.yml`), with the core, server
and test dependencies. Everything but `models.py` must import without torch:
`models.py` imports it inside each function.

## Models

| Model                    | Licence          | Notes                                                                                                                     |
| ------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `facebook/sam3`          | Meta SAM License | Gated: the host's Hugging Face token must belong to an account that accepted it.                                          |
| `ZhengPeng7/BiRefNet_HR` | MIT              | Runs remote code, so `models.py` pins the revision whose code was read. Bump it only after reading the new `birefnet.py`. |
