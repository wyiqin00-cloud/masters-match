"""Attach scoped Hong Kong study periods and application rounds to both web exports."""

import csv
import hashlib
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

TABLE = Path(__file__).resolve().parents[1] / "data/details/hk-study-dates.csv"


def apply_hk_dates(programs, sources):
    by_name = {(p["schoolNameZh"], p["name"]): p for p in programs}
    with TABLE.open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            program = by_name.get((row["school"], row["program"]))
            if program is None:
                continue
            dates = [date.fromisoformat(d) for d in row["dates"].split("|") if d]
            status = row["status"]
            if dates != sorted(set(dates)) or bool(dates) != (status not in {"missing", "unpublished"}):
                raise ValueError(f"Invalid application rounds for {row['program']}")
            program["durationMonths"] = int(row["months"]) if row["months"] else None
            program["durationText"] = row["duration"]
            program["intake"] = row["intake"]
            refs = program["provenance"]["sourceIds"]
            numbers = []
            for url in dict.fromkeys(filter(None, [row["source"], row["schedule"]])):
                sid = "src." + hashlib.sha1(url.encode()).hexdigest()[:12]
                sources.setdefault(sid, {
                    "id": sid, "url": url, "host": urlsplit(url).hostname,
                    "title": f"{row['school']} · {row['program']} · 学制与申请",
                    "checkedAt": row["checked"], "uses": ["official"], "evidenceClass": "official",
                })
                if sid not in refs:
                    refs.append(sid)
                numbers.append(str(refs.index(sid) + 1))

            labels = [f"第{i + 1}轮" if len(dates) > 1 else "申请" for i in range(len(dates))]
            if status == "next":
                labels = ["下一轮"]
            if status == "conflict":
                labels[-1] += "（项目页，待核）"
            if status != "next":
                program["events"] = [
                    {"label": f"{row['scope']} · {label}截止", "date": d.isoformat(),
                     "time": "23:59" if "23:59" in row["note"] else "", "zone": "Asia/Hong_Kong"}
                    for label, d in zip(labels, dates)
                ]
            else:
                program["events"] = [{"label": "学院下一轮截止", "date": dates[0].isoformat(),
                                      "time": "12:00", "zone": "未核"}]
            lines = [f"{row['intake']} 入学 · {row['scope']}"]
            lines.extend(f"{label}截止 {d}" for label, d in zip(labels, dates))
            if status == "unpublished":
                lines.append("官网尚未公布")
            if row["note"]:
                lines.append(row["note"])
            lines.append("学制与申请见来源 " + "、".join(numbers))
            program["admissions"]["deadlines"] = "；".join(lines)
            # A college's next round, a disputed date or a previous intake cannot close a program.
            program["deadlineStatus"] = {
                "fixed": "当届有效", "rolling": "滚动招生", "next": "当届有效",
                "missing": "待核", "unpublished": "官网尚未公布", "conflict": "待核",
            }[status]
            if status in {"fixed", "rolling"}:
                program["finalDeadline"] = dates[-1].isoformat()
            elif status == "next":
                program["nextRoundDate"] = dates[0].isoformat()
