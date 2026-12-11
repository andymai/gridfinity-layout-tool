"""The trace service on Modal: a Server with one L4 per container, scaled to
zero when idle.

Deploy from the repo root: `pnpm run build:trace-finish`, then
`modal deploy services/trace/modal_app.py`. Set `TRACE_MODAL_APP` to deploy
another copy under a different name.

Two Modal secrets, created by hand and never kept in the repo:
- `huggingface`: `HF_TOKEN` for an account with access to the gated
  facebook/sam3 weights. Only the image step that downloads the weights reads
  it, and a change to the source does not run that step again.
- `gflt-trace`: `TRACE_TOKEN_SECRET`, the value the app's API signs tokens
  with, and `TRACE_ALLOWED_ORIGINS`, the app's origin. `TRACE_APP_ORIGIN`, the
  app that POST /photo sends outlines to, turns that endpoint on.
  `TRACE_MODAL_SECRET` names another secret for another copy.
"""

from __future__ import annotations

import os
from pathlib import Path

import modal

APP_NAME = os.environ.get('TRACE_MODAL_APP', 'gflt-trace')
SERVICE_SECRET = os.environ.get('TRACE_MODAL_SECRET', 'gflt-trace')
WEIGHTS = '/weights'
PINS = Path(__file__).parent / 'trace_service' / 'pins.py'

# The app's trace steps, bundled from its TypeScript. The image copies the
# file, so a deploy without it would serve a /photo that always fails.
FINISH_SCRIPT = Path(__file__).parent / 'trace_service' / 'finish.mjs'
if modal.is_local() and not FINISH_SCRIPT.exists():
    raise RuntimeError('Build the trace steps first: pnpm run build:trace-finish')


def download_weights() -> None:
    """Both models at their pinned revisions, baked into the image, so a cold
    start reads them from disk and needs no token."""
    from huggingface_hub import snapshot_download

    from trace_service import pins

    snapshot_download(pins.SAM3_REPO, revision=pins.SAM3_REVISION)
    snapshot_download(pins.BIREFNET_REPO, revision=pins.BIREFNET_REVISION)


# The versions the bench measured (runs/full5): the service is pinned to them.
image = (
    modal.Image.debian_slim(python_version='3.12')
    .uv_pip_install('torch==2.14.1', index_url='https://download.pytorch.org/whl/cu130')
    .uv_pip_install(
        'transformers==5.24.1',
        'timm==1.0.31',
        'kornia==0.9.2',
        'einops==0.8.2',
        'numpy==2.5.4',
        'pillow==13.0.0',
        'shapely==2.2.0',
        'scikit-image==0.26.0',
        'fastapi==0.165.0',
        'opentelemetry-api==1.45.3',
        'python-multipart==0.0.34',
        'uvicorn==0.55.0',
        'huggingface-hub==2.5.0',
        # Node for the app's trace steps: the newest LTS that has a wheel.
        'nodejs-wheel-binaries==24.19.0',
    )
    .env({'HF_HOME': WEIGHTS})
    # Only the pins come before the weights: a layer above them that changes
    # with the source would download the gated weights again on each deploy.
    .add_local_file(PINS, '/root/trace_service/pins.py', copy=True)
    .run_function(download_weights, secrets=[modal.Secret.from_name('huggingface')])
    .env({'HF_HUB_OFFLINE': '1'})
    .add_local_python_source('trace_service', copy=True, ignore=~modal.FilePatternMatcher('**/*.py', '**/finish.mjs'))
    # Modal imports this file again in each container, where the deploy's
    # environment is gone: the names go into the image so both sides agree.
    .env({'TRACE_MODAL_APP': APP_NAME, 'TRACE_MODAL_SECRET': SERVICE_SECRET})
)

app = modal.App(APP_NAME, image=image)


class SharedNonces:
    """Spent token nonces in a Modal Dict that every container shares, so a
    token starts one trace across all of them. An entry outlives its 5-minute
    token; Modal drops it after 7 days unused."""

    def __init__(self) -> None:
        self.store = modal.Dict.from_name(f'{APP_NAME}-spent-tokens', create_if_missing=True)

    async def spend(self, nonce: str, exp: float, now: float) -> bool:
        return await self.store.put.aio(nonce, exp, skip_if_exists=True)


@app.server(
    # L4 first, as the bench ran; when none is free, Modal takes the next type
    # rather than leave the scan waiting minutes for an L4.
    gpu=['L4', 'A10', 'L40S'],
    secrets=[modal.Secret.from_name(SERVICE_SECRET)],
    # A Server, not a web Function: Modal keeps a Function's inputs for up to
    # 7 days, and a Server's requests only pass through, never written to disk.
    # Tokens gate the service, not Modal.
    unauthenticated=True,
    # A scan's wake-up and its photo share one container, as do scans that
    # come together: past four requests in flight, a second GPU comes up, and
    # a container takes no fifth. `models.GPU` keeps its traces to one at a time.
    target_concurrency=4,
    max_concurrency=4,
    # At most two GPUs, however many scans come at once.
    max_containers=2,
    # Long enough for one scan session, from its wake-up (GET /warm) through its
    # last photo: with no container, Modal answers 503 and the reader waits for
    # a cold start.
    scaledown_window=600,
    # The first boot, with no snapshot yet, loads both models from disk.
    startup_timeout=600,
    # A cold start restores the GPU with both models loaded and warm, in place
    # of importing torch and loading them again.
    enable_memory_snapshot=True,
    experimental_options={'enable_gpu_snapshot': True},
)
class Trace:
    @modal.enter(snap=True)
    def load(self) -> None:
        from PIL import Image

        from trace_service import models

        models.detector()
        models.refiner()
        # One pass of each, so CUDA's first-run work goes into the snapshot too.
        models.detect(Image.new('RGB', (1024, 768), (200, 200, 200)))
        models.refine(Image.new('RGB', (512, 512), (200, 200, 200)))

    @modal.enter(snap=False)
    def serve(self) -> None:
        import threading

        import uvicorn

        # Built after the restore, so each container reads the secret then.
        from trace_service.server import app_from_env

        # No access log: a Server's stdout is kept as container logs, and the
        # access log would put each client's address there.
        config = uvicorn.Config(
            app_from_env(SharedNonces()),
            host='0.0.0.0',
            port=8000,
            access_log=False,
            log_level='warning',
        )
        threading.Thread(target=uvicorn.Server(config).run, daemon=True).start()
