from pathlib import Path

from .asia_oceania import build_asia_oceania
from .common import Builder
from .regional_json import build_regional_json


def build_dataset(root: str | Path):
    root = Path(root).resolve()
    builder = Builder()
    build_regional_json(builder, root, "north-america")
    build_regional_json(builder, root, "europe")
    build_asia_oceania(builder, root)
    return builder.finish()
