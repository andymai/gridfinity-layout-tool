import threading
import time

import pytest

from trace_service import models


@pytest.mark.parametrize('name', ['detect', 'refine'])
def test_model_calls_take_turns_on_the_gpu(monkeypatch, name):
    running = 0
    most = 0
    count = threading.Lock()

    def model(_image):
        nonlocal running, most
        with count:
            running += 1
            most = max(most, running)
        time.sleep(0.05)
        with count:
            running -= 1

    other = 'refine' if name == 'detect' else 'detect'
    monkeypatch.setattr(models, f'_{name}', model)
    monkeypatch.setattr(models, f'_{other}', model)
    calls = [threading.Thread(target=getattr(models, n), args=(None,)) for n in (name, other, name, other)]
    for call in calls:
        call.start()
    for call in calls:
        call.join()

    assert most == 1
