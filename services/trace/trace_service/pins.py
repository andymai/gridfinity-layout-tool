# The image build copies this file alone, ahead of the rest of the source, to
# download the weights: it must import nothing.

# BiRefNet_HR runs remote code from its repository, so it is pinned to the
# revision whose code was read (birefnet.py sha256 2a45b4e0ece72d7c...).
BIREFNET_REPO = 'ZhengPeng7/BiRefNet_HR'
BIREFNET_REVISION = 'a7a562f6fd16021180f2f4348f4de003a2d3d1e1'
SAM3_REPO = 'facebook/sam3'
# Pinned too, so the detector cannot change between deployments unseen.
SAM3_REVISION = '3c879f39826c281e95690f02c7821c4de09afae7'
