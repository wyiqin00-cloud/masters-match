from __future__ import annotations

import csv
import json
import re
from pathlib import Path

from .asia_review import evidence_status
from .costs import parse_cost_text
from .common import (
    Builder,
    DATASETS,
    content_hash,
    extract_urls,
    load_json,
    normalized_name,
    stable_id,
    value_status,
)


def read_csv(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def classify_path(path: str):
    if "本科直博" in path:
        return "doctorate", "direct_bachelor_doctorate"
    if "硕博连读" in path or "硕博直通" in path:
        if "学硕" in path:
            return "master", "master_to_doctorate"
        return "unknown", "integrated_master_doctorate"
    return "master", "standard_master"


def route_types(path: str):
    result = []
    if "推免" in path:
        result.append("recommendation_exemption")
    if "统考" in path:
        result.append("national_exam")
    if not result and "网申" in path:
        result.append("direct_application")
    return result or ["unknown"]


def route_fields(raw, kind):
    specific = "recommendation_exemption" if raw["scope"] == "仅推免" else raw.get("routeType")
    if raw.get("reviewOnly") or (specific and specific != kind):
        return {}
    fields = dict(raw["fields"])
    if kind == "recommendation_exemption" and "统考初试" in fields:
        fields.pop("统考初试")
        fields.pop("复试", None)
    return fields


def country_or_region(raw_region: str):
    return {"大陆": "中国大陆", "香港": "中国香港", "新加坡": "新加坡", "澳洲": "澳大利亚"}.get(raw_region, raw_region or "待核验")


def add_scoped_rule(builder: Builder, rid: str, intake_id: str, route_id: str, field: str, narrative: str, scope: str, index: int, evidence_id: str):
    rule_id = stable_id("asia-evidence-rule", f"{rid}:{route_id}:{index}:{field}")
    builder.add(
        "admissionRules",
        {
            "id": rule_id,
            "intakeId": intake_id,
            "routeId": route_id,
            "trackId": None,
            "applicantGroup": scope or None,
            "category": field,
            "studentField": None,
            "ruleStrength": "informational",
            "valueStatus": value_status(narrative),
            "operator": None,
            "valueNumber": None,
            "valueText": narrative,
            "valueUnit": None,
            "scale": None,
            "alternativeGroup": None,
            "alternativeOption": None,
            "exceptions": "",
            "applicability": scope or "按原始复合键和路径适用",
            "stage": "application",
            "systemAction": "display_only",
            "provisional": True,
            "reconciliationStatus": "unknown",
            "reviewStatus": "pending",
            "executable": False,
            "narrative": narrative,
            "sourceRecordIds": [rid],
            "evidenceIds": [evidence_id],
        },
    )
    return rule_id


def build_asia_oceania(builder: Builder, root: Path):
    dataset = "asia-oceania"
    evidence_rows = load_json(root / "data/details/evidence.json")
    descriptor = dict(DATASETS[dataset])
    descriptor["counts"] = {
        "schools": 28,
        "entryPaths": 363,
        "tracks": 285,
        "names": 392,
        "evidence": len(evidence_rows),
    }
    builder.add("datasets", descriptor)

    unit_rows = read_csv(root / "data/discovery/units.csv")
    discovery_rows = read_csv(root / "data/discovery/programs.csv")
    school_rows = read_csv(root / "data/entry/schools.csv")
    entry_rows = read_csv(root / "data/entry/programs.csv")

    regions = {}
    for raw in discovery_rows:
        regions.setdefault(raw["范围ID"], raw["地区"])
    school_names = {}
    for raw in unit_rows:
        school_names.setdefault(raw["ID"], raw["学校"])
    school_names["S09"] = "上海纽约大学"
    school_names["S10"] = "中欧国际工商学院"

    primary_by_school = {}
    partners_by_school = {}
    for school_id, school_name in school_names.items():
        primary_by_school[school_id] = stable_id("institution", f"asia:{school_id}")
    partners_by_school["S09"] = [
        ("nyu-stern-school-of-business", "NYU Stern School of Business", "美国")
    ]
    partners_by_school["S10"] = [
        ("escp-business-school", "ESCP Business School", "待核验")
    ]

    unit_by_key = {}

    def ensure_institution(school_id: str, rid: str):
        institution_id = primary_by_school[school_id]
        aliases = []
        school_hint = next((item for item in school_rows if item["ID"] == school_id), None)
        if school_hint and school_hint["学校检索名"]:
            aliases.append({"name": school_hint["学校检索名"], "nameType": "search", "language": None, "sourceRecordIds": [rid]})
        builder.add(
            "institutions",
            {
                "id": institution_id,
                "officialName": school_names[school_id],
                "nameZh": school_names[school_id],
                "countryOrRegion": country_or_region(regions.get(school_id, "")),
                "regionCodes": ["asia_oceania"],
                "aliases": aliases,
                "rankings": [],
                "details": {"sourceSchoolId": school_id},
                "sourceRecordIds": [rid],
            },
        )
        partner_ids = []
        for partner_key, partner_name, partner_country in partners_by_school.get(school_id, []):
            partner_id = stable_id("institution", partner_key)
            partner_ids.append(partner_id)
            builder.add(
                "institutions",
                {
                    "id": partner_id,
                    "officialName": partner_name,
                    "nameZh": None,
                    "countryOrRegion": partner_country,
                    "regionCodes": ["asia_oceania"],
                    "aliases": [],
                    "rankings": [],
                    "details": {"partnershipSourceSchoolId": school_id},
                    "sourceRecordIds": [rid],
                },
            )
        return institution_id, partner_ids

    def ensure_unit(school_id: str, unit_name: str, rid: str, parent_name: str | None = None):
        key = (school_id, unit_name)
        if key in unit_by_key:
            return unit_by_key[key]
        institution_id, _ = ensure_institution(school_id, rid)
        unit_id = stable_id("admin-unit", f"asia:{school_id}:{normalized_name(unit_name)}")
        parent_id = unit_by_key.get((school_id, parent_name)) if parent_name else None
        builder.add(
            "adminUnits",
            {
                "id": unit_id,
                "institutionId": institution_id,
                "parentUnitId": parent_id,
                "officialName": unit_name,
                "unitType": "partner" if "合作方" in unit_name else "unknown",
                "validYear": None,
                "details": {"sourceSchoolId": school_id},
                "sourceRecordIds": [rid],
            },
        )
        unit_by_key[key] = unit_id
        return unit_id

    for index, raw in enumerate(unit_rows):
        external_key = f"{raw['ID']}:{raw['单位或入口']}:{raw['下层单位或领域']}"
        rid = builder.record_id(dataset, "data/discovery/units.csv", external_key)
        institution_id, partner_ids = ensure_institution(raw["ID"], rid)
        unit_id = ensure_unit(raw["ID"], raw["单位或入口"], rid)
        links = [("institution", institution_id), ("adminUnit", unit_id)]
        links.extend(("institution", item) for item in partner_ids)
        lower = raw["下层单位或领域"]
        if lower and "、" not in lower:
            child_id = ensure_unit(raw["ID"], lower, rid, raw["单位或入口"])
            links.append(("adminUnit", child_id))
        for url in extract_urls(raw["学校来源"]):
            links.append(("source", builder.source(url)))
        builder.record(dataset, "data/discovery/units.csv", "adminUnit", external_key, raw, "formal", links)

    for raw in school_rows:
        external_key = raw["ID"]
        rid = builder.record_id(dataset, "data/entry/schools.csv", external_key)
        institution_id, partner_ids = ensure_institution(raw["ID"], rid)
        institution = next(item for item in builder.data["institutions"] if item["id"] == institution_id)
        aliases = list(institution["aliases"])
        if raw["学校检索名"]:
            aliases.append({"name": raw["学校检索名"], "nameType": "search", "language": None, "sourceRecordIds": [rid]})
        updated = dict(institution)
        updated["aliases"] = aliases
        updated["sourceRecordIds"] = institution["sourceRecordIds"] + [rid]
        updated["details"] = {**institution["details"], "readingHint": raw["阅读提示"], "verificationHint": raw["核验提醒"]}
        builder.add("institutions", updated)
        links = [("institution", institution_id)] + [("institution", item) for item in partner_ids]
        builder.record(dataset, "data/entry/schools.csv", "schoolHint", external_key, raw, "formal", links)

    program_by_base_key = {}
    program_by_id = {}
    intake_by_id = {}
    route_by_path_key = {}
    route_by_id = {}
    base_key_by_program = {}

    for raw in entry_rows:
        school_id = raw["ID"]
        unit_name = raw["招生单位或入口"]
        project_name = raw["项目或专业"]
        path = raw["路径"]
        cycle = raw["适用期"]
        external_key = f"{school_id}:{unit_name}:{project_name}:{path}:{cycle}"
        rid = builder.record_id(dataset, "data/entry/programs.csv", external_key)
        primary, partner_ids = ensure_institution(school_id, rid)
        unit_id = ensure_unit(school_id, unit_name, rid)
        degree_level, cultivation_path = classify_path(path)
        base_key = (school_id, unit_name, project_name)
        program_key = (*base_key, degree_level, cultivation_path)
        program_id = stable_id("program", "asia:" + ":".join(program_key))
        institution_roles = [
            {"institutionId": primary, "role": "primary", "sourceRecordIds": [rid]}
        ] + [
            {"institutionId": item, "role": "partner", "sourceRecordIds": [rid]} for item in partner_ids
        ]
        program = {
            "id": program_id,
            "officialName": project_name,
            "degreeLevel": degree_level,
            "programType": "unknown",
            "cultivationPath": cultivation_path,
            "primaryInstitutionId": primary,
            "institutionRoles": institution_roles,
            "unitRoles": [{"unitId": unit_id, "role": "admissions", "validYear": 2027 if cycle == "2027" else None, "sourceRecordIds": [rid]}],
            "majors": [{"name": project_name, "code": None, "catalogScheme": "china_catalog" if re.search(r"\b\d{4,6}\b", project_name) else "unknown", "validYear": 2027 if cycle == "2027" else None}],
            "discipline": project_name,
            "careerTracks": [],
            "aliases": [],
            "verificationStatus": "verified" if raw["证据分组"] == "当届" else "pending",
            "officialUrl": None,
            "regionalDetails": {"pathLabels": [path], "evidenceGroups": [raw["证据分组"]], "descriptions": [raw["说明"]]},
            "sourceRecordIds": [rid],
        }
        builder.add("programs", program)
        program_by_base_key.setdefault(base_key, []).append(program_id)
        program_by_id[program_id] = program
        base_key_by_program[program_id] = base_key
        intake_id = stable_id("intake", f"{program_id}:{cycle}")
        intake = {
            "id": intake_id,
            "programId": program_id,
            "intakeLabel": cycle,
            "academicYear": int(cycle) if cycle.isdigit() else None,
            "startDate": None,
            "availabilityStatus": "verify_current_portal" if cycle == "2027" else "unknown",
            "durationMonths": None,
            "attendanceMode": None,
            "teachingLanguage": None,
            "campusText": None,
            "curriculum": {},
            "outcomes": {},
            "funding": [],
            "regionalDetails": {"descriptions": [raw["说明"]], "evidenceGroups": [raw["证据分组"]]},
            "sourceRecordIds": [rid],
        }
        builder.add("intakes", intake)
        intake_by_id[intake_id] = intake
        links = [("program", program_id), ("intake", intake_id), ("adminUnit", unit_id)]
        route_ids = []
        for route_type in route_types(path):
            route_id = stable_id("admission-route", f"{intake_id}:{route_type}")
            route_ids.append(route_id)
            route = {
                "id": route_id,
                "intakeId": intake_id,
                "routeType": route_type,
                "officialName": path if len(route_types(path)) == 1 else f"{path} / {route_type}",
                "cultivationPath": cultivation_path,
                "bachelorEntryStatus": "explicit",
                "applicantGroups": [
                    {
                        "label": "本院/校外及例外按原始说明" if "本院" in raw["说明"] else "适用人群按原始说明",
                        "conditions": {"text": raw["说明"]},
                        "sourceRecordIds": [rid],
                    }
                ],
                "trackIds": [],
                "verificationStatus": "verified" if raw["证据分组"] == "当届" else "pending",
                "details": {"originalPath": path, "evidenceFields": [], "descriptions": [raw["说明"]], "combinedSourcePath": len(route_types(path)) > 1},
                "sourceRecordIds": [rid],
            }
            builder.add("admissionRoutes", route)
            route_by_id[route_id] = route
            route_by_path_key.setdefault((school_id, unit_name, project_name, path), []).append(route_id)
            links.append(("admissionRoute", route_id))
        if school_id == "S10" and project_name == "Global MiM":
            credential_id = stable_id("credential", "asia:S10:global-mim")
            program_credential_id = stable_id("program-credential", f"{program_id}:{credential_id}")
            builder.add(
                "credentials",
                {
                    "id": credential_id,
                    "officialName": "Global Master in Management",
                    "degreeLevel": "master",
                    "degreeCategory": "unknown",
                    "awardingInstitutionId": None,
                    "sourceRecordIds": [rid],
                },
            )
            builder.add(
                "programCredentials",
                {
                    "id": program_credential_id,
                    "programId": program_id,
                    "credentialId": credential_id,
                    "intakeId": None,
                    "awardType": "double",
                    "conditions": "原始记录明确中欧与ESCP双学位；各校授予学位名称与条件待逐项核验",
                    "sourceRecordIds": [rid],
                },
            )
            links.extend([("credential", credential_id), ("programCredential", program_credential_id)])
        for url in extract_urls(raw["来源"]):
            links.append(("source", builder.source(url)))
        builder.record(dataset, "data/entry/programs.csv", "entryPath", external_key, raw, "formal", links)

    for index, raw in enumerate(read_csv(root / "data/entry/names.csv")):
        base_key = (raw["ID"], raw["招生单位或入口"], raw["项目或专业"])
        external_key = f"{index}:" + ":".join(base_key)
        rid = builder.record_id(dataset, "data/entry/names.csv", external_key)
        program_ids = sorted(set(program_by_base_key.get(base_key, [])))
        links = []
        for program_id in program_ids:
            program = next(item for item in builder.data["programs"] if item["id"] == program_id)
            aliases = list(program["aliases"])
            for field, name_type in [
                ("中文检索名", "translation"),
                ("英文检索名", "translation"),
                ("简称", "abbreviation"),
            ]:
                if raw[field]:
                    aliases.append({"name": raw[field], "nameType": name_type, "language": "zh" if field == "中文检索名" else "en", "sourceRecordIds": [rid]})
            updated = dict(program)
            updated["aliases"] = aliases
            updated["sourceRecordIds"] = program["sourceRecordIds"] + [rid]
            builder.add("programs", updated)
            links.append(("program", program_id))
        source_ids = [builder.source(url) for url in extract_urls(raw["名称来源"])]
        links.extend(("source", item) for item in source_ids)
        if program_ids:
            builder.record(dataset, "data/entry/names.csv", "programName", external_key, raw, "formal", links)
        else:
            review_id = stable_id("review", f"asia:name:{index}")
            builder.add(
                "reviewItems",
                {
                    "id": review_id,
                    "datasetId": dataset,
                    "category": "name_without_formal_program",
                    "reason": "名称记录覆盖待核线索，未进入正式项目",
                    "sourceRecordIds": [rid],
                    "candidateEntityLinks": [],
                    "status": "open",
                    "details": dict(raw),
                },
            )
            builder.record(dataset, "data/entry/names.csv", "programName", external_key, raw, "review", [("reviewItem", review_id)] + links)

    for index, raw in enumerate(read_csv(root / "data/entry/tracks.csv")):
        path_key = (raw["ID"], raw["招生单位或入口"], raw["项目或专业"], raw["路径"])
        external_key = f"{index}:" + ":".join(path_key) + f":{raw['方向或培养选项']}"
        rid = builder.record_id(dataset, "data/entry/tracks.csv", external_key)
        route_ids = route_by_path_key.get(path_key, [])
        links = []
        for route_id in route_ids:
            route = next(item for item in builder.data["admissionRoutes"] if item["id"] == route_id)
            intake = next(item for item in builder.data["intakes"] if item["id"] == route["intakeId"])
            program_id = intake["programId"]
            track_id = stable_id("track", f"{program_id}:{normalized_name(raw['方向或培养选项'])}")
            aliases = []
            for field, name_type in [("英文名或检索译名", "translation"), ("简称", "abbreviation"), ("检索别名", "search")]:
                if raw[field]:
                    aliases.append({"name": raw[field], "nameType": name_type, "language": "en" if field != "检索别名" else None, "sourceRecordIds": [rid]})
            builder.add(
                "tracks",
                {
                    "id": track_id,
                    "programId": program_id,
                    "officialName": raw["方向或培养选项"],
                    "trackType": "joint_degree" if "双学位" in raw["方向或培养选项"] or "双硕士" in raw["方向或培养选项"] else "study_option",
                    "separateApplication": "unknown",
                    "selectionStage": None,
                    "validYear": intake["academicYear"],
                    "aliases": aliases,
                    "sourceRecordIds": [rid],
                },
            )
            updated = dict(route)
            updated["trackIds"] = route["trackIds"] + [track_id]
            updated["sourceRecordIds"] = route["sourceRecordIds"] + [rid]
            builder.add("admissionRoutes", updated)
            links.extend([("track", track_id), ("admissionRoute", route_id)])
        source_ids = [builder.source(url) for url in extract_urls(raw["来源"])]
        links.extend(("source", item) for item in source_ids)
        if route_ids:
            builder.record(dataset, "data/entry/tracks.csv", "track", external_key, raw, "formal", links)
        else:
            review_id = stable_id("review", f"asia:track:{index}")
            builder.add(
                "reviewItems",
                {
                    "id": review_id,
                    "datasetId": dataset,
                    "category": "track_without_formal_route",
                    "reason": "方向记录未匹配正式路径",
                    "sourceRecordIds": [rid],
                    "candidateEntityLinks": [],
                    "status": "open",
                    "details": dict(raw),
                },
            )
            builder.record(dataset, "data/entry/tracks.csv", "track", external_key, raw, "review", [("reviewItem", review_id)] + links)

    for index, raw in enumerate(evidence_rows):
        path_key = tuple(raw["key"])
        external_key = f"{index}:" + ":".join(path_key) + f":{raw.get('scope', '')}"
        rid = builder.record_id(dataset, "data/details/evidence.json", external_key)
        route_ids = route_by_path_key.get(path_key, [])
        # Combined CSV paths can split into two routes. Respect the narrower evidence scope.
        specific_type = raw.get("routeType")
        if raw.get("scope") == "仅推免":
            specific_type = "recommendation_exemption"
        if specific_type:
            route_ids = [rid_ for rid_ in route_ids if route_by_id[rid_]["routeType"] == specific_type]
        if raw.get("reviewOnly"):
            route_ids = []
        source_id = builder.source(raw["source"])
        evidence_id = stable_id("evidence", f"asia:{index}")
        builder.add(
            "evidence",
            {
                "id": evidence_id,
                "sourceId": source_id,
                "excerpt": json.dumps(raw["fields"], ensure_ascii=False, sort_keys=True),
                "locator": raw["section"] or None,
                "originalLanguage": None,
                "verificationStatus": evidence_status(raw),
                "checkedAt": raw["checked"],
                "sourceRecordIds": [rid],
            },
        )
        links = [("source", source_id), ("evidence", evidence_id)]
        for route_id in route_ids:
            route = next(item for item in builder.data["admissionRoutes"] if item["id"] == route_id)
            updated = dict(route)
            fields = route_fields(raw, route["routeType"])
            fields["_scope"] = raw.get("scope", "")
            fields["_cycle"] = raw["cycle"]
            updated["details"] = {**route["details"], "evidenceFields": route["details"]["evidenceFields"] + [fields]}
            updated["sourceRecordIds"] = route["sourceRecordIds"] + [rid]
            builder.add("admissionRoutes", updated)
            links.append(("admissionRoute", route_id))
            for field_index, (field, narrative) in enumerate(raw["fields"].items()):
                if field not in fields:
                    continue
                rule_id = add_scoped_rule(builder, rid, route["intakeId"], route_id, field, str(narrative), raw.get("scope", ""), field_index, evidence_id)
                links.append(("admissionRule", rule_id))
                if field == "学费":
                    cost_rows = parse_cost_text(
                        str(narrative),
                        source_record_id=rid,
                        intake_id=route["intakeId"],
                        route_id=route_id,
                        default_type="tuition",
                        academic_year=raw["cycle"],
                        id_prefix=f"{rid}:{route_id}:{field_index}:tuition",
                    )
                    for cost in cost_rows:
                        if re.search("国际生|国际学生|国际付费名额|国际申请人", raw["scope"]):
                            cost["applicantGroup"] = "international"
                        builder.add("costs", cost)
                        links.append(("cost", cost["id"]))
            for event_index, event in enumerate(raw.get("events", [])):
                date = event.get("date")
                time = event.get("time")
                zone = event.get("zone")
                if zone in {"", "未核", "待核", "待核验"}:
                    zone = None
                if date and time:
                    deadline = f"{date}T{time}"
                    precision = "minute"
                else:
                    deadline = date
                    precision = "date" if date else "unknown"
                label = event.get("label", "事件")
                event_type = "material_submission" if any(marker in label for marker in ("材料", "纸件", "提交")) else "application_round"
                if "夏令营" in label:
                    event_type = "summer_camp"
                elif "面试" in label:
                    event_type = "interview"
                event_id = stable_id("admission-event", f"{rid}:{route_id}:{event_index}")
                builder.add(
                    "admissionEvents",
                    {
                        "id": event_id,
                        "routeId": route_id,
                        "eventType": event_type,
                        "label": label,
                        "startsAt": None,
                        "deadlineAt": deadline,
                        "datePrecision": precision,
                        "timeZone": zone or None,
                        "selectionEffect": raw.get("scope") or None,
                        "sourceRecordIds": [rid],
                    },
                )
                links.append(("admissionEvent", event_id))
        if route_ids:
            builder.record(dataset, "data/details/evidence.json", "routeEvidence", external_key, raw, "formal", links)
        else:
            review_id = stable_id("review", f"asia:evidence:{index}")
            builder.add(
                "reviewItems",
                {
                    "id": review_id,
                    "datasetId": dataset,
                    "category": "evidence_without_formal_route",
                    "reason": "仅供复核，来源或适用范围待确认" if raw.get("reviewOnly") else "详情证据未匹配正式路径",
                    "sourceRecordIds": [rid],
                    "candidateEntityLinks": [],
                    "status": "open",
                    "details": {"key": raw["key"], "scope": raw.get("scope")},
                },
            )
            builder.record(dataset, "data/details/evidence.json", "routeEvidence", external_key, raw, "review", [("reviewItem", review_id)] + links)

    for index, raw in enumerate(read_csv(root / "data/entry/hold.csv")):
        external_key = f"{index}:" + ":".join([raw["ID"], raw["招生单位或入口"], raw["项目或专业"], raw["路径"]])
        rid = builder.record_id(dataset, "data/entry/hold.csv", external_key)
        source_ids = [builder.source(url) for url in extract_urls(raw["来源"])]
        if raw["路径"] == "排除":
            archive_id = stable_id("archive", f"asia:hold:{index}")
            builder.add(
                "archivedRecords",
                {
                    "id": archive_id,
                    "datasetId": dataset,
                    "category": "hold_excluded",
                    "reason": raw["说明"],
                    "schoolName": school_names.get(raw["ID"], raw["ID"]),
                    "programName": f"{raw['招生单位或入口']} / {raw['项目或专业']}",
                    "replacementProgramId": None,
                    "sourceRecordIds": [rid],
                    "sourceIds": source_ids,
                    "rawStatus": raw["路径"],
                },
            )
            links = [("archivedRecord", archive_id)] + [("source", item) for item in source_ids]
            builder.record(dataset, "data/entry/hold.csv", "hold", external_key, raw, "archive", links)
        else:
            review_id = stable_id("review", f"asia:hold:{index}")
            builder.add(
                "reviewItems",
                {
                    "id": review_id,
                    "datasetId": dataset,
                    "category": "hold",
                    "reason": raw["说明"],
                    "sourceRecordIds": [rid],
                    "candidateEntityLinks": [],
                    "status": "open",
                    "details": dict(raw),
                },
            )
            links = [("reviewItem", review_id)] + [("source", item) for item in source_ids]
            builder.record(dataset, "data/entry/hold.csv", "hold", external_key, raw, "review", links)

    review_files = [
        ("data/discovery/programs.csv", "discovery_program", "discovery_candidate"),
        ("data/discovery/ceibs-rounds.csv", "discovery_round", "discovery_event"),
        ("data/pilot/routes.json", "pilot_route", "pilot_evidence"),
    ]
    for filename, external_type, category in review_files:
        path = root / filename
        rows = load_json(path) if path.suffix == ".json" else read_csv(path)
        for index, raw in enumerate(rows):
            external_key = f"{index}:{content_hash(raw)[:16]}"
            rid = builder.record_id(dataset, filename, external_key)
            review_id = stable_id("review", f"asia:{category}:{index}")
            builder.add(
                "reviewItems",
                {
                    "id": review_id,
                    "datasetId": dataset,
                    "category": category,
                    "reason": "发现或试点证据仅用于审核追溯，不进入默认候选",
                    "sourceRecordIds": [rid],
                    "candidateEntityLinks": [],
                    "status": "open",
                    "details": dict(raw),
                },
            )
            urls = extract_urls(raw.get("官网") or raw.get("source") or raw.get("来源"))
            source_ids = [builder.source(url) for url in urls]
            links = [("reviewItem", review_id)] + [("source", item) for item in source_ids]
            builder.record(dataset, filename, external_type, external_key, raw, "review", links)

    derived_files = [
        "data/entry/coverage.csv",
        "data/details/coverage.csv",
        "data/pilot/scope.csv",
    ]
    for filename in derived_files:
        for index, raw in enumerate(read_csv(root / filename)):
            external_key = f"{index}:{content_hash(raw)[:16]}"
            builder.record(dataset, filename, "derivedRow", external_key, raw, "derived_only")
