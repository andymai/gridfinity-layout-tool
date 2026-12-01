# trace service

Traces tools in a photo on a GPU, for the scan's server mode. SAM 3 finds each
tool from a concept prompt, and BiRefNet_HR traces each one on a crop of the
full-resolution photo. The browser keeps its own size reference and its own
finishing tail; this service only returns outlines.

Nothing here is deployed yet, and nothing in the app calls it.

## Contract

- **In:** the photo as taken, an optional search region (the sheet the browser
  found) and optional hint boxes (the browser's colour-pass shapes), both in
  photo pixels after EXIF orientation.
- **Out:** each tool's outline and holes in photo pixels, with its source:
  `detected` (SAM 3) or `hint` (a browser box that no detection covered).
- The photo is decoded in memory and never stored.
- A photo over 50 MP, more than 32 hints, a hint outside the photo, or a region
  that is not a simple polygon of 3 to 64 points is refused.

## Run

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r pyproject.toml --all-extras
.venv/bin/python -m trace_service.cli photo.jpg --region '[[x, y], ...]' > out.json
.venv/bin/python -m pytest -q                               # CPU tests
TRACE_GPU_PHOTO=photo.jpg .venv/bin/python -m pytest -q    # and the models
```

CI runs the CPU tests only (`Trace service` in `ci.yml`). `geometry.py` and
`pipeline.py` must import without torch: `models.py` imports it inside each
function.

## Models

| Model                    | Licence          | Notes                                                                                                                     |
| ------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `facebook/sam3`          | Meta SAM License | Gated: the host's Hugging Face token must belong to an account that accepted it.                                          |
| `ZhengPeng7/BiRefNet_HR` | MIT              | Runs remote code, so `models.py` pins the revision whose code was read. Bump it only after reading the new `birefnet.py`. |
