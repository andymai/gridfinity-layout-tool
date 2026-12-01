import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent


def run_cli(*args):
    return subprocess.run(
        [sys.executable, '-m', 'trace_service.cli', *args], cwd=HERE, capture_output=True, text=True
    )


def test_cli_reports_a_bad_region_without_a_traceback(tmp_path):
    photo = tmp_path / 'p.jpg'
    photo.write_bytes(b'')
    result = run_cli(str(photo), '--region', '[[1, 2, 3]]')
    assert result.returncode == 2
    assert 'Traceback' not in result.stderr
    assert '--region must be' in result.stderr


def test_cli_reports_malformed_json_without_a_traceback(tmp_path):
    photo = tmp_path / 'p.jpg'
    photo.write_bytes(b'')
    result = run_cli(str(photo), '--hints', '[1,')
    assert result.returncode == 2
    assert 'Traceback' not in result.stderr


def test_cli_refuses_a_string_that_python_would_iterate_as_numbers(tmp_path):
    photo = tmp_path / 'p.jpg'
    photo.write_bytes(b'')
    result = run_cli(str(photo), '--hints', '["1234"]')
    assert result.returncode == 2
    assert '--hints must be' in result.stderr
