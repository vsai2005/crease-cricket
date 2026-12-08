"""Headless Blender entry point for building and registering cricket game assets."""

from __future__ import annotations

import importlib
import sys
import traceback
from pathlib import Path

sys.dont_write_bytecode = True

REPO_ROOT = Path(__file__).resolve().parents[2]
TOOLS_DIR = REPO_ROOT / "tools"
CRICKET_DIR = Path(__file__).resolve().parent

# Later asset tasks append module names here in build order (e.g. "stadium", "surfaces").
# Each listed module must define a callable build(), run(), or main() entry point.
BUILD_STEPS: list[str] = ["stadium", "surfaces", "characters", "rig", "animations", "lod", "equipment"]


def _ensure_import_paths() -> None:
    """Ensure repository, tools, and cricket package paths are importable."""
    for directory in (REPO_ROOT, TOOLS_DIR, CRICKET_DIR):
        text = str(directory)
        if text not in sys.path:
            sys.path.insert(0, text)


def _load_step_module(step_name: str):
    """Import a build step module from tools.cricket or by dotted module path."""
    if "." in step_name:
        return importlib.import_module(step_name)
    qualified = f"tools.cricket.{step_name}"
    try:
        return importlib.import_module(qualified)
    except ModuleNotFoundError as error:
        if error.name != qualified:
            raise
        return importlib.import_module(step_name)


def _run_step(step_name: str) -> None:
    """Import and execute one build step module."""
    print(f"[build_all] Running step: {step_name}", flush=True)
    module = _load_step_module(step_name)
    entry = next(
        (
            candidate
            for name in ("build", "run", "main")
            if callable(candidate := getattr(module, name, None))
        ),
        None,
    )
    if entry is None:
        raise AttributeError(
            f"Build step '{step_name}' must define a callable build(), run(), or main() function"
        )
    entry()


def run_all(steps: list[str] | None = None) -> None:
    """Execute configured BUILD_STEPS in order."""
    _ensure_import_paths()
    active_steps = BUILD_STEPS if steps is None else steps
    if not active_steps:
        print("[build_all] No BUILD_STEPS configured; nothing to build.", flush=True)
        return
    for step_name in active_steps:
        _run_step(step_name)


def main() -> int:
    """Run all build steps and return 0 on success or 1 on any exception."""
    try:
        run_all()
    except Exception:
        traceback.print_exc(file=sys.stderr)
        sys.stderr.flush()
        return 1
    return 0


if __name__ == "__main__":
    exit_code = main()
    if exit_code != 0:
        sys.exit(exit_code)
