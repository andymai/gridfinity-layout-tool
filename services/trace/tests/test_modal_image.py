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


# The download step fetches the gated SAM 3 weights with the build's HF_TOKEN.
# Its cache key covers every layer above it and, unless include_source is off,
# the content of modal_app.py: an edit to either would download them again.
def test_only_weights_py_reaches_the_image_before_the_download():
    layers = _image_layers()
    download = next(i for i, call in enumerate(layers) if call.func.attr == 'run_function')
    copies = [call for call in layers[:download] if call.func.attr.startswith('add_local')]
    assert [call.func.attr for call in copies] == ['add_local_file']
    assert ast.unparse(copies[0].args[1]) == "'/root/trace_service/weights.py'"


def test_the_download_runs_from_weights_py_without_modal_app():
    call = next(call for call in _image_layers() if call.func.attr == 'run_function')
    assert ast.unparse(call.args[0]) == 'weights.download'
    keywords = {k.arg: ast.unparse(k.value) for k in call.keywords}
    assert keywords['include_source'] == 'False'


def test_weights_py_imports_nothing_at_load():
    tree = ast.parse((ROOT / 'trace_service' / 'weights.py').read_text())
    imports = [n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom)) and getattr(n, 'module', None) != '__future__']
    assert imports == []
