import numpy as np
from shapely.geometry import Polygon

from trace_service import geometry


def square(x0, y0, x1, y1):
    return Polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


def test_pick_boxes_drops_repeats_and_boxes_off_the_sheet():
    region = square(0, 0, 100, 100)
    detected = [(10, 10, 40, 40), (11, 11, 41, 41), (150, 150, 180, 180)]
    picked = geometry.pick_boxes(detected, [], region)
    assert picked == [((10, 10, 40, 40), 'detected')]


def test_pick_boxes_adds_a_hint_only_where_no_detection_covers_it():
    region = square(0, 0, 100, 100)
    detected = [(10, 10, 40, 40)]
    hints = [(12, 12, 38, 38), (60, 60, 90, 90), (120, 10, 140, 30)]
    picked = geometry.pick_boxes(detected, hints, region)
    assert picked == [((10, 10, 40, 40), 'detected'), ((60, 60, 90, 90), 'hint')]


def test_pick_boxes_takes_no_fragment_of_a_tool_the_detector_found_whole():
    # The colour pass broke pliers into a jaw piece: small against the whole
    # tool's box, so their IoU is low, but it lies wholly inside it.
    detected = [(10, 10, 100, 40)]
    jaw = (70, 15, 100, 35)
    assert geometry.iou(jaw, detected[0]) < 0.3
    assert geometry.pick_boxes(detected, [jaw], None) == [((10, 10, 100, 40), 'detected')]


def test_part_of_traced_drops_a_hint_outline_inside_a_traced_tool():
    traced = [[(10, 10), (100, 10), (100, 40), (10, 40)]]
    assert geometry.part_of_traced([(70, 15), (100, 15), (100, 35), (70, 35)], traced)
    assert not geometry.part_of_traced([(120, 15), (150, 15), (150, 35), (120, 35)], traced)


def test_pick_boxes_keeps_everything_without_a_region():
    assert len(geometry.pick_boxes([(500, 500, 600, 600)], [], None)) == 1


def test_crop_box_clamps_to_the_photo():
    assert geometry.crop_box((0, 0, 100, 50), 110, 60) == (0, 0, 110, 58)


def field_with(*boxes, size=(100, 200)):
    f = np.zeros(size, dtype=np.float32)
    for x0, y0, x1, y1 in boxes:
        f[y0:y1, x0:x1] = 1.0
    return f


def test_tool_ring_takes_the_box_s_own_tool_over_a_neighbour():
    # The box's tool on the left, part of a neighbour on the right.
    field = field_with((10, 20, 60, 80), (150, 10, 200, 90))
    ring = geometry.tool_ring(field, 0.5, (110, 220, 160, 280), (100, 200))
    assert ring is not None
    xs = [x for x, _ in ring.outline]
    assert min(xs) < 115 and max(xs) < 165


def test_tool_ring_keeps_a_hole_and_drops_a_speck():
    field = field_with((10, 10, 90, 90))
    field[30:70, 30:70] = 0.0  # a ring's hole
    field[15:17, 15:17] = 0.0  # a speck
    ring = geometry.tool_ring(field, 0.5, (10, 10, 90, 90), (0, 0))
    assert ring is not None
    assert len(ring.holes) == 1
    hole = Polygon(ring.holes[0])
    assert 1400 < hole.area < 1700


def test_tool_ring_keeps_a_thin_shaft_to_its_tip():
    field = field_with((10, 30, 60, 70), (60, 48, 190, 52))
    ring = geometry.tool_ring(field, 0.5, (10, 30, 190, 70), (0, 0))
    assert ring is not None
    assert max(x for x, _ in ring.outline) > 188


def test_tool_ring_returns_none_when_nothing_overlaps_the_box():
    field = field_with((150, 10, 190, 50))
    assert geometry.tool_ring(field, 0.5, (0, 0, 40, 40), (0, 0)) is None
