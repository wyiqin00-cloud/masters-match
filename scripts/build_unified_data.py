#!/usr/bin/env python3

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.unified import build_dataset
from scripts.unified.common import COLLECTIONS


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--output", type=Path, default=Path("build/unified"))
    args = parser.parse_args()
    dataset = build_dataset(args.root)
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    files = []
    for collection in COLLECTIONS:
        raw = (json.dumps(dataset[collection], ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        path = output / f"{collection}.json"
        path.write_bytes(raw)
        files.append({"path": path.name, "records": len(dataset[collection]), "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()})
    manifest = {"schemaVersion": dataset["schemaVersion"], "files": files}
    (output / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(output), "counts": {name: len(dataset[name]) for name in COLLECTIONS}}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
