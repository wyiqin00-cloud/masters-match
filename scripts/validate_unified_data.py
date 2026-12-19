#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.unified import build_dataset
from scripts.unified.common import COLLECTIONS
from scripts.unified.validation import reconciliation_summary, validate_dataset


def load_output(input_dir: Path):
    dataset = {"schemaVersion": "1.0.0"}
    for collection in COLLECTIONS:
        dataset[collection] = json.loads((input_dir / f"{collection}.json").read_text(encoding="utf-8"))
    return dataset


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--input", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    dataset = load_output(args.input) if args.input else build_dataset(args.root)
    schema = json.loads((ROOT / "schemas/unified-data.schema.json").read_text(encoding="utf-8"))
    schema_errors = []
    for error in sorted(Draft202012Validator(schema).iter_errors(dataset), key=lambda item: list(item.path)):
        location = "/".join(str(item) for item in error.path)
        schema_errors.append(f"{location}: {error.message}")
        if len(schema_errors) >= 100:
            break
    errors = schema_errors + validate_dataset(dataset)
    report = {"ok": not errors, "errors": errors, "summary": reconciliation_summary(dataset)}
    text = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(text, encoding="utf-8")
    print(text, end="")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
