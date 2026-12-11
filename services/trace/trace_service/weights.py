# The image build copies this file alone, ahead of the rest of the source, and
# runs download() from it: at module level it must import nothing.

# BiRefNet_HR runs remote code from its repository, so it is pinned to the
# revision whose code was read (birefnet.py sha256 2a45b4e0ece72d7c...).
BIREFNET_REPO = 'ZhengPeng7/BiRefNet_HR'
BIREFNET_REVISION = 'a7a562f6fd16021180f2f4348f4de003a2d3d1e1'
SAM3_REPO = 'facebook/sam3'
# Pinned too, so the detector cannot change between deployments unseen.
SAM3_REVISION = '3c879f39826c281e95690f02c7821c4de09afae7'


def download() -> None:
    """Both models at their pinned revisions, baked into the image, so a cold
    start reads them from disk and needs no token."""
    from huggingface_hub import snapshot_download

    snapshot_download(SAM3_REPO, revision=SAM3_REVISION)
    snapshot_download(BIREFNET_REPO, revision=BIREFNET_REVISION)
