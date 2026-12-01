"""Model loading for the trace service, once per process.

torch is imported inside the functions, so the pure parts of the service
import, and test, without it.
"""

from __future__ import annotations

import threading
from functools import cache

import numpy as np
from PIL import Image

# BiRefNet_HR runs remote code from its repository, so it is pinned to the
# revision whose code was read (birefnet.py sha256 2a45b4e0ece72d7c...).
BIREFNET_REPO = 'ZhengPeng7/BiRefNet_HR'
BIREFNET_REVISION = 'a7a562f6fd16021180f2f4348f4de003a2d3d1e1'
BIREFNET_SIZE = 2048
SAM3_REPO = 'facebook/sam3'
# Pinned too, so the detector cannot change between deployments unseen.
SAM3_REVISION = '3c879f39826c281e95690f02c7821c4de09afae7'
DETECT_PHRASE = 'tool'
DETECT_THRESHOLD = 0.3

# A container serves several requests at once, but one trace near fills a
# 24 GB GPU, so the model calls take turns.
GPU = threading.Lock()


@cache
def device() -> str:
    import torch

    return 'cuda' if torch.cuda.is_available() else 'cpu'


@cache
def detector():
    """SAM 3 with a concept prompt. The repository is gated: the host needs a
    Hugging Face token whose account accepted Meta's SAM License."""
    from transformers import Sam3Model, Sam3Processor

    return (
        Sam3Model.from_pretrained(SAM3_REPO, revision=SAM3_REVISION).to(device()).eval(),
        Sam3Processor.from_pretrained(SAM3_REPO, revision=SAM3_REVISION),
    )


@cache
def refiner():
    from transformers import AutoModelForImageSegmentation

    model = AutoModelForImageSegmentation.from_pretrained(
        BIREFNET_REPO, trust_remote_code=True, revision=BIREFNET_REVISION
    )
    model = model.to(device()).eval()
    return model.half() if device() == 'cuda' else model


def detect(image: Image.Image) -> list[tuple[float, float, float, float]]:
    """Tool boxes in photo pixels, most confident first."""
    with GPU:
        return _detect(image)


def refine(crop: Image.Image) -> np.ndarray:
    """BiRefNet_HR's foreground probability over the crop, 0 to 1."""
    with GPU:
        return _refine(crop)


def _detect(image: Image.Image) -> list[tuple[float, float, float, float]]:
    import torch

    model, processor = detector()
    with torch.inference_mode():
        inputs = processor(images=image, text=DETECT_PHRASE, return_tensors='pt').to(device())
        found = processor.post_process_instance_segmentation(
            model(**inputs), threshold=DETECT_THRESHOLD, mask_threshold=0.5, target_sizes=[(image.height, image.width)]
        )[0]
    order = found['scores'].argsort(descending=True)
    return [tuple(float(v) for v in found['boxes'][i].cpu()) for i in order]


def _refine(crop: Image.Image) -> np.ndarray:
    import torch

    model = refiner()
    w, h = crop.size
    side = max(w, h)
    square = Image.new('RGB', (side, side), (255, 255, 255))
    square.paste(crop, (0, 0))
    x = np.asarray(square.resize((BIREFNET_SIZE, BIREFNET_SIZE), Image.BICUBIC), dtype=np.float32) / 255.0
    x = (x - np.array([0.485, 0.456, 0.406], dtype=np.float32)) / np.array([0.229, 0.224, 0.225], dtype=np.float32)
    with torch.inference_mode():
        t = torch.from_numpy(x.transpose(2, 0, 1)).unsqueeze(0).to(device())
        t = t.half() if device() == 'cuda' else t
        pred = model(t)[-1].sigmoid().float()
        pred = torch.nn.functional.interpolate(pred, size=(side, side), mode='bilinear', align_corners=False)
    return pred[0, 0, :h, :w].cpu().numpy()
