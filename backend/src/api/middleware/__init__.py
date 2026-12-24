"""Make the middleware/ package win over the sibling middleware.py module."""
import importlib.util
import sys
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "src.api._middleware_impl", Path(__file__).resolve().parent.parent / "middleware.py"
)
_mod = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = _mod
_spec.loader.exec_module(_mod)

ErrorHandlingMiddleware = _mod.ErrorHandlingMiddleware
RequestTimingMiddleware = _mod.RequestTimingMiddleware
__all__ = ["ErrorHandlingMiddleware", "RequestTimingMiddleware"]
