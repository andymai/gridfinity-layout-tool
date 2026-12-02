import io
import os
from pathlib import Path

import pytest
from PIL import Image

from trace_service import pipeline


def jpeg(width, height, orientation=None):
    buf = io.BytesIO()
    image = Image.new('RGB', (width, height), (200, 200, 200))
    exif = Image.Exif()
    if orientation is not None:
        exif[0x0112] = orientation
    image.save(buf, format='JPEG', exif=exif.tobytes())
    return buf.getvalue()


def test_open_photo_applies_exif_orientation_like_the_browser():
    # Orientation 6: the camera held on its side, shown turned a quarter.
    image = pipeline.open_photo(jpeg(40, 20, orientation=6))
    assert image.size == (20, 40)


def test_open_photo_refuses_a_photo_past_the_pixel_limit(monkeypatch):
    monkeypatch.setattr(pipeline, 'MAX_PIXELS', 100)
    with pytest.raises(pipeline.TraceInputError):
        pipeline.open_photo(jpeg(40, 20))


def test_check_inputs_refuses_hints_outside_the_photo():
    with pytest.raises(pipeline.TraceInputError):
        pipeline.check_inputs(100, 100, None, [(10, 10, 120, 50)])


def test_check_inputs_refuses_too_many_hints():
    with pytest.raises(pipeline.TraceInputError):
        pipeline.check_inputs(100, 100, None, [(1, 1, 2, 2)] * (pipeline.MAX_HINTS + 1))


def test_check_inputs_refuses_a_crossed_region():
    with pytest.raises(pipeline.TraceInputError):
        pipeline.check_inputs(100, 100, [(0, 0), (50, 50), (50, 0), (0, 50)], [])


def test_check_inputs_takes_a_sheet_outline():
    region = pipeline.check_inputs(100, 100, [(5, 5), (95, 5), (95, 95), (5, 95)], [])
    assert region is not None and region.area == 8100


GPU_PHOTO = os.environ.get('TRACE_GPU_PHOTO')


@pytest.mark.skipif(not GPU_PHOTO, reason='set TRACE_GPU_PHOTO to a tool photo to run the models')
def test_traces_a_real_photo():
    image = pipeline.open_photo(Path(GPU_PHOTO).read_bytes())
    result = pipeline.trace(image)
    assert result.tools, 'no tool traced'
    assert all(len(t.outline) >= 3 for t in result.tools)


def test_check_inputs_refuses_an_oversized_photo_from_any_caller(monkeypatch):
    monkeypatch.setattr(pipeline, 'MAX_PIXELS', 100)
    with pytest.raises(pipeline.TraceInputError):
        pipeline.check_inputs(40, 20, None, [])


@pytest.mark.parametrize('text', ['[[NaN, 1]]', '[[Infinity, 1]]', '[[-Infinity, 1]]', '[[1' + '0' * 400 + ', 1]]'])
def test_parse_number_lists_refuses_numbers_that_are_not_finite(text):
    with pytest.raises(pipeline.TraceInputError, match='finite'):
        pipeline.parse_number_lists(text, 2, 'region')


def test_open_photo_refuses_bytes_that_are_not_an_image():
    with pytest.raises(pipeline.TraceInputError, match='not a readable image'):
        pipeline.open_photo(b'not an image')


@pytest.mark.parametrize('kind', ['GIF', 'BMP', 'TIFF'])
def test_open_photo_reads_only_what_a_browser_sends(kind):
    buf = io.BytesIO()
    Image.new('RGB', (8, 8)).save(buf, format=kind)
    with pytest.raises(pipeline.TraceInputError, match='not a readable image'):
        pipeline.open_photo(buf.getvalue())


@pytest.mark.parametrize('kind', ['JPEG', 'PNG', 'WEBP'])
def test_open_photo_reads_a_photo_from_a_browser(kind):
    buf = io.BytesIO()
    Image.new('RGB', (8, 8)).save(buf, format=kind)
    assert pipeline.open_photo(buf.getvalue()).size == (8, 8)


def test_open_photo_refuses_a_decompression_bomb(monkeypatch):
    monkeypatch.setattr(Image, 'MAX_IMAGE_PIXELS', 100)
    with pytest.raises(pipeline.TraceInputError, match='too large'):
        pipeline.open_photo(jpeg(40, 30))


def test_trace_steps_reports_each_box_as_it_goes(monkeypatch):
    import numpy as np

    monkeypatch.setattr(pipeline.models, 'detect', lambda image: [(50.0, 50.0, 150.0, 150.0)])

    def refine(crop):
        field = np.zeros((crop.height, crop.width), dtype=np.float32)
        field[crop.height // 4 : 3 * crop.height // 4, crop.width // 4 : 3 * crop.width // 4] = 1.0
        return field

    monkeypatch.setattr(pipeline.models, 'refine', refine)
    image = Image.new('RGB', (200, 200), (200, 200, 200))
    steps = list(pipeline.trace_steps(image, hints=[(60.0, 60.0, 140.0, 140.0), (170.0, 10.0, 190.0, 30.0)]))

    assert [s['type'] for s in steps] == ['found', 'traced', 'traced', 'done']
    # The hint inside the detection is that tool; the other is traced as its own box.
    assert steps[0]['boxes'] == [[50.0, 50.0, 150.0, 150.0], [170.0, 10.0, 190.0, 30.0]]
    assert steps[1]['tool'] is not None and steps[1]['count'] == 2
    assert steps[-1]['result'].tools[0] is steps[1]['tool']
    assert pipeline.trace(image, hints=[(60.0, 60.0, 140.0, 140.0)]).tools[0].outline == steps[1]['tool'].outline


def test_trace_steps_times_its_own_work_not_the_reader(monkeypatch):
    import numpy as np

    now = [0.0]
    monkeypatch.setattr(pipeline.time, 'monotonic', lambda: now[0])

    def detect(image):
        now[0] += 0.25
        return [(50.0, 50.0, 150.0, 150.0)]

    def refine(crop):
        now[0] += 0.5
        return np.zeros((crop.height, crop.width), dtype=np.float32)

    monkeypatch.setattr(pipeline.models, 'detect', detect)
    monkeypatch.setattr(pipeline.models, 'refine', refine)
    steps = pipeline.trace_steps(Image.new('RGB', (200, 200)))
    for step in steps:
        if step['type'] == 'done':
            break
        now[0] += 10.0  # A reader that takes its time with each step.

    assert step['result'].ms == 750
