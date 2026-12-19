"""从组仓库运行 python3 scripts/check_pilot.py --months 0"""
import argparse
import csv
import json
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/pilot"


def check(condition, context):
    if not condition:
        raise ValueError(context)


def explain(row, months, cycle):
    if not row["cycle"] or cycle != row["cycle"]:
        return "年份待核或不同，仅供查阅"
    if "any_of" in row:
        return "逐条核学历路径，不能按工龄统一排除"
    minimum = row.get("experience_months")
    if minimum is None:
        return "未编码工龄条件"
    if minimum == 0:
        return "不强制工作经验"
    if months is None:
        return "请补充取得资格后的全职工作月数"
    return "仅工龄项达到" if months >= minimum else "该模式工龄不足"


def main():
    parser = argparse.ArgumentParser(description="单项演示，不判断申请开放或录取资格")
    parser.add_argument("--months", type=int, help="取得资格后的全职工作月数")
    parser.add_argument("--cycle", default="2026/27")
    args = parser.parse_args()
    if args.months is not None and args.months < 0:
        parser.error("月数不能为负")
    with (DATA / "scope.csv").open(encoding="utf8") as f:
        scope = list(csv.DictReader(f))
    ids = set()
    for item in scope:
        check(item["id"] not in ids and all(item.values()), item)
        ids.add(item["id"])
        path, line = item["locator"].split("#L")
        check(item["original_label"] in (ROOT / path).read_text(encoding="utf8").splitlines()[int(line)-1], item)
    rows = json.loads((DATA / "routes.json").read_text(encoding="utf8"))
    keys = set()
    for row in rows:
        key = tuple(row[k] for k in ("school", "program", "cycle", "route"))
        check(key not in keys and row["school"] in ids, key)
        keys.add(key)
        date.fromisoformat(row["checked"])
        check(row["source"].startswith("https://") and row["section"] and row["gap"] and row["facts"], key)
        if "experience_months" in row:
            check(type(row["experience_months"]) is int and row["experience_months"] >= 0 and "any_of" not in row, key)
    hk = {r["route"]: r for r in rows if r["school"] == "S13" and r["cycle"] == "2026/27" and r["program"] == "HKUST MSc in Finance"}
    part = hk["Part-time"]
    check(explain(hk["Full-time"], 0, "2026/27") == "不强制工作经验", "全日制")
    for months, expected in [(None, "请补充"), (0, "该模式"), (11, "该模式"), (12, "仅工龄")]:
        check(explain(part, months, "2026/27").startswith(expected), months)
    check(explain(part, 0, "2027").startswith("年份"), "跨年误用")
    print(len(ids), dict(Counter(s["region"] for s in scope)), len(rows), "条样例，检查通过")
    for row in rows:
        print(row["program"], row["route"], explain(row, args.months, args.cycle))
        print("  ", row["gap"], row["source"])


if __name__ == "__main__":
    main()
