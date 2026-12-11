import json
import shutil
import time
import textwrap

import pytest
from PIL import Image

from trace_service import finish

# Speaks the protocol of scripts/trace-finish.ts: it answers from what it read,
# so a test sees what the driver sent.
FAKE = textwrap.dedent(
    """
    let buffered = Buffer.alloc(0);
    let header = null;
    let step = 0;
    process.stdin.on('data', (chunk) => {
      buffered = Buffer.concat([buffered, chunk]);
      for (;;) {
        if (step === 0) {
          const at = buffered.indexOf(10);
          if (at < 0) return;
          header = JSON.parse(buffered.subarray(0, at).toString());
          buffered = buffered.subarray(at + 1);
          step = 1;
        } else if (step === 1) {
          const size = header.width * header.height * 4;
          if (buffered.length < size) return;
          const first = Array.from(buffered.subarray(0, 4));
          buffered = buffered.subarray(size);
          if (header.settings && header.settings.fail === 'ask') process.exit(3);
          process.stdout.write(JSON.stringify({ ask: { region: null, hints: [[0, 0, header.sent.width, header.sent.height]], header, first } }) + '\\n');
          step = 2;
        } else {
          const at = buffered.indexOf(10);
          if (at < 0) return;
          const { reply } = JSON.parse(buffered.subarray(0, at).toString());
          if (header.settings && header.settings.fail === 'finish') {
            process.stderr.write('the steps broke');
            process.exit(1);
          }
          if (header.settings && header.settings.hang) return;
          process.stdout.write(JSON.stringify({ finished: { svg: '<svg/>', reply } }) + '\\n');
          return;
        }
      }
    });
    """
)

NODE = shutil.which('node') or finish.node_binary()


@pytest.fixture
def script(tmp_path):
    path = tmp_path / 'fake.mjs'
    path.write_text(FAKE)
    return path


def steps(script, settings=None, **kwargs):
    image = Image.new('RGB', (4, 3), (10, 20, 30))
    return finish.NodeSteps(image, (8, 6), settings or {}, script=script, node=NODE, **kwargs)


def test_sends_the_header_and_the_pixels_then_the_reply(script):
    with steps(script, {'keepHoles': True}) as run:
        ask = run.ask()
        assert ask['header'] == {'width': 4, 'height': 3, 'sent': {'width': 8, 'height': 6}, 'settings': {'keepHoles': True}}
        assert ask['first'] == [10, 20, 30, 255]
        assert run.finish({'width': 8, 'height': 6, 'tools': []}) == {
            'svg': '<svg/>',
            'reply': {'width': 8, 'height': 6, 'tools': []},
        }


@pytest.mark.parametrize('fail', ['ask', 'finish'])
def test_a_step_that_stops_is_an_error_with_its_reason(script, fail):
    with steps(script, {'fail': fail}) as run, pytest.raises(finish.FinishError) as caught:
        run.ask()
        run.finish(None)
    if fail == 'finish':
        assert 'the steps broke' in str(caught.value)


def test_a_step_that_hangs_is_stopped_at_the_deadline(script):
    with steps(script, {'hang': True}, timeout=1.0) as run:
        run.ask()
        with pytest.raises(finish.FinishError):
            run.finish(None)


def test_the_deadline_leaves_out_the_wait_for_the_model(script):
    with steps(script, timeout=0.5) as run:
        run.ask()
        time.sleep(1.0)
        assert run.finish(None) == {'svg': '<svg/>', 'reply': None}


def test_copies_the_photo_at_the_sizes_the_scan_page_uses():
    photo = Image.new('RGB', (5000, 2501))
    assert finish.trace_copy(photo).size == (1280, 640)
    assert finish.sent_copy(photo).size == (4096, 2049)
    small = Image.new('RGB', (1000, 600))
    assert finish.trace_copy(small) is small
    assert finish.sent_copy(small) is small


@pytest.mark.skipif(not finish.FINISH_SCRIPT.exists(), reason='build it with pnpm run build:trace-finish')
def test_runs_the_bundle_of_the_app():
    image = Image.new('RGB', (40, 30), (20, 20, 20))
    with finish.NodeSteps(image, (80, 60), {}) as run:
        assert run.ask() == {'region': None, 'hints': []}
        assert run.finish(None) == 'none'


def test_the_reply_line_is_json(script):
    with steps(script) as run:
        run.ask()
        result = run.finish({'note': 'a "quoted" value'})
    assert json.dumps(result['reply']) == '{"note": "a \\"quoted\\" value"}'
