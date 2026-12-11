import ast
from pathlib import Path

ROOT = Path(__file__).parent.parent


def _image_layers() -> list[ast.Call]:
    tree = ast.parse((ROOT / 'modal_app.py').read_text())
    image = next(
        node.value
        for node in tree.body
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'image' for t in node.targets)
    )
    calls = []
    while isinstance(image, ast.Call) and isinstance(image.func, ast.Attribute):
        calls.append(image)
        image = image.func.value
    return calls[::-1]


# The weights layer downloads the gated SAM 3 weights with the build's
# HF_TOKEN. A layer above it that copies the service source would download
# them again on every source change, and on every change to finish.mjs.
def test_only_the_pins_reach_the_image_before_the_weights():
    names = [call.func.attr for call in _image_layers()]
    weights = names.index('run_function')
    assert 'add_local_python_source' not in names[:weights]
    copies = [call for call in _image_layers()[:weights] if call.func.attr.startswith('add_local')]
    assert [call.func.attr for call in copies] == ['add_local_file']
    assert ast.unparse(copies[0].args[1]) == "'/root/trace_service/pins.py'"


def test_the_weights_step_reads_only_the_pins():
    tree = ast.parse((ROOT / 'modal_app.py').read_text())
    download = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'download_weights')
    imported = {
        f'{node.module}.{alias.name}'
        for node in ast.walk(download)
        if isinstance(node, ast.ImportFrom) and node.module and node.module.startswith('trace_service')
        for alias in node.names
    }
    assert imported == {'trace_service.pins'}


def test_the_pins_import_nothing():
    tree = ast.parse((ROOT / 'trace_service' / 'pins.py').read_text())
    imports = [n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom)) and getattr(n, 'module', None) != '__future__']
    assert imports == []
