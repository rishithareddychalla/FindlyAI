import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
EVAL_PATH = ROOT / "scripts" / "eval-matching.py"


def run_eval():
    spec = importlib.util.spec_from_file_location("eval_matching", str(EVAL_PATH))
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod.evaluate_all_splits()
