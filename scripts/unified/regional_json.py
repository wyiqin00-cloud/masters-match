from __future__ import annotations

import re
from pathlib import Path

from .costs import parse_cost_text
from .common import (
    Builder,
    DATASETS,
    extract_urls,
    load_json,
    normalized_name,
    stable_id,
    value_status,
    verification_status,
)


MASTER_RULE_FIELDS = {
    "researchAndThesis": "research",
    "internshipAndWorkExperience": "work_experience",
    "recommendations": "recommendation",
    "prerequisites": "prerequisites",
    "undergraduateMajorRestriction": "undergraduate_major",
    "standardizedTests": "standardized_tests",
    "englishProficiency": "english",
    "internationalStudentEligibility": "international_eligibility",
    "applicationRoundsAndDeadlines2027": "application_deadline",
    "otherMaterials": "materials",
}

DOCTORAL_RULE_FIELDS = {
    "directBachelorEligibility": "bachelor_entry",
    "gpaRequirement": "gpa_hard",
    "researchAndWriting": "research",
    "prerequisites": "prerequisites",
    "academicRecommendations": "recommendation",
    "standardizedTests": "standardized_tests",
    "englishProficiency": "english",
    "supervisorContactPolicy": "supervisor_contact",
    "deadline2027": "application_deadline",
}


def program_type(raw: dict) -> str:
    identity = raw.get("identity", {})
    text = identity.get("degreeType", "") or raw.get("cultivationType", "")
    if "可选研究" in text:
        return "taught_with_research"
    if "研究" in text and "授课" not in text:
        return "research"
    if "授课" in text:
        return "taught"
    return "unknown"


def add_analysis(builder: Builder, rid: str, program_id: str, intake_id: str | None, kind: str, content: str, basis: str, status: str):
    if not content:
        return None
    analysis_id = stable_id("analysis", f"{rid}:{kind}")
    builder.add(
        "analyses",
        {
            "id": analysis_id,
            "programId": program_id,
            "intakeId": intake_id,
            "analysisType": kind,
            "content": content,
            "basis": basis,
            "authorType": "source",
            "reviewStatus": "approved" if status == "已核验" else "pending",
            "sourceRecordIds": [rid],
        },
    )
    return analysis_id


def add_narrative_rule(builder: Builder, rid: str, intake_id: str, route_id: str | None, category: str, narrative: str, student_field: str | None = None):
    if not narrative:
        return None
    rule_id = stable_id("narrative-rule", f"{rid}:{route_id or 'intake'}:{category}")
    builder.add(
        "admissionRules",
        {
            "id": rule_id,
            "intakeId": intake_id,
            "routeId": route_id,
            "trackId": None,
            "applicantGroup": None,
            "category": category,
            "studentField": student_field,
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
            "applicability": "见原始叙述；适用人群、例外与路径需逐项审核",
            "stage": "application",
            "systemAction": "display_only",
            "provisional": True,
            "reconciliationStatus": "unknown",
            "reviewStatus": "pending",
            "executable": False,
            "narrative": narrative,
            "sourceRecordIds": [rid],
            "evidenceIds": [],
        },
    )
    return rule_id


def duration_months(text: str | None):
    if not text:
        return None
    matches = re.findall(r"(\d+(?:\.\d+)?)\s*(?:个月|months?)\b", text, re.IGNORECASE)
    return float(matches[0]) if len(matches) == 1 else None


def build_regional_json(builder: Builder, root: Path, dataset: str):
    directory = root / "data" / dataset
    manifest = load_json(directory / "manifest.json")
    descriptor = dict(DATASETS[dataset])
    descriptor["counts"] = manifest["counts"]
    builder.add("datasets", descriptor)
    region = descriptor["regionCode"]

    source_external_map = {}
    for raw in load_json(directory / "sources.json"):
        rid = builder.record_id(dataset, "sources.json", raw["id"])
        source_id = builder.source(raw["url"], raw["id"], "official")
        source_external_map[raw["id"]] = source_id
        builder.add(
            "sources",
            {
                "id": source_id,
                "url": raw["url"],
                "host": raw["host"],
                "externalIds": [raw["id"]],
                "title": None,
                "sourceType": "official",
                "publishedAt": None,
                "checkedAt": None,
                "details": {"references": raw["references"]},
            },
        )
        builder.record(dataset, "sources.json", "source", raw["id"], raw, "formal", [("source", source_id)])

    schools = load_json(directory / "schools.json")
    school_institutions = {}
    for raw in schools:
        external_key = raw["id"]
        rid = builder.record_id(dataset, "schools.json", external_key)
        if raw["id"] == "university-of-zurich-joint-eth-zurich":
            institution_specs = [
                ("university-of-zurich", "University of Zurich", "苏黎世大学"),
                ("eth-zurich", "ETH Zurich", "苏黎世联邦理工"),
            ]
        else:
            institution_specs = [(raw["id"], raw["name"], raw.get("europe", {}).get("chineseName"))]
        institution_ids = []
        links = []
        for institution_key, official_name, name_zh in institution_specs:
            institution_id = stable_id("institution", institution_key)
            institution_ids.append(institution_id)
            aliases = []
            if name_zh:
                aliases.append({"name": name_zh, "nameType": "translation", "language": "zh", "sourceRecordIds": [rid]})
            rankings = []
            for item in raw["rankings"].values():
                match = re.search(r"20\d{2}", item["list"])
                rankings.append(
                    {
                        "listName": item["list"],
                        "year": int(match.group()) if match else 0,
                        "rank": item["rank"],
                        "displayRank": item["displayRank"],
                        "tied": item["tied"],
                        "listed": item["listed"],
                        "sourceRecordIds": [rid],
                    }
                )
                for url in extract_urls(item.get("source")):
                    source_id = builder.source(url, source_type="ranking")
                    links.append(("source", source_id))
            builder.add(
                "institutions",
                {
                    "id": institution_id,
                    "officialName": official_name,
                    "nameZh": name_zh or None,
                    "countryOrRegion": raw["country"],
                    "regionCodes": [region],
                    "aliases": aliases,
                    "rankings": rankings,
                    "details": {
                        "coverageEntryId": raw["id"],
                        "coverageEntryName": raw["name"],
                        "businessSchoolOrDepartments": raw["businessSchoolOrDepartments"],
                        "qualification": raw["qualification"],
                        "counts": raw["counts"],
                        "regional": raw.get("europe", {}),
                    },
                    "sourceRecordIds": [rid],
                },
            )
            links.append(("institution", institution_id))
        school_institutions[raw["id"]] = institution_ids
        builder.record(dataset, "schools.json", "school", external_key, raw, "formal", links)

    program_map = {}
    intake_map = {}
    school_by_id = {item["id"]: item for item in schools}

    def add_credential(raw, rid, program_id, primary_institution_id):
        if dataset != "europe":
            return []
        award = raw.get("europe", {}).get("awardTypeOriginal", "").strip()
        if not award or "待核" in award:
            return []
        credential_id = stable_id("credential", f"{program_id}:{normalized_name(award)}")
        link_id = stable_id("program-credential", f"{program_id}:{credential_id}")
        builder.add(
            "credentials",
            {
                "id": credential_id,
                "officialName": award,
                "degreeLevel": "master",
                "degreeCategory": "unknown",
                "awardingInstitutionId": primary_institution_id,
                "sourceRecordIds": [rid],
            },
        )
        builder.add(
            "programCredentials",
            {
                "id": link_id,
                "programId": program_id,
                "credentialId": credential_id,
                "intakeId": None,
                "awardType": "unknown",
                "conditions": "授予安排按原始记录保留，单/双/联合学位待逐项核验",
                "sourceRecordIds": [rid],
            },
        )
        return [("credential", credential_id), ("programCredential", link_id)]

    for raw in load_json(directory / "programs.json"):
        external_key = raw["id"]
        rid = builder.record_id(dataset, "programs.json", external_key)
        institutions = school_institutions[raw["schoolId"]]
        primary = institutions[0]
        identity = raw["identity"]
        program_id = stable_id(
            "program",
            f"{dataset}:{raw['schoolId']}:{normalized_name(raw['name'])}:master:{normalized_name(identity['college'])}",
        )
        program_map[external_key] = program_id
        unit_id = stable_id("admin-unit", f"{primary}:{normalized_name(identity['college'])}")
        if identity["college"]:
            builder.add(
                "adminUnits",
                {
                    "id": unit_id,
                    "institutionId": primary,
                    "parentUnitId": None,
                    "officialName": identity["college"],
                    "unitType": "unknown",
                    "validYear": None,
                    "details": {},
                    "sourceRecordIds": [rid],
                },
            )
        institution_roles = [
            {"institutionId": institution_id, "role": "primary" if index == 0 else "partner", "sourceRecordIds": [rid]}
            for index, institution_id in enumerate(institutions)
        ]
        unit_roles = []
        if identity["college"]:
            unit_roles.append({"unitId": unit_id, "role": "administering", "validYear": None, "sourceRecordIds": [rid]})
        builder.add(
            "programs",
            {
                "id": program_id,
                "officialName": raw["name"],
                "degreeLevel": "master",
                "programType": program_type(raw),
                "cultivationPath": "standard_master",
                "primaryInstitutionId": primary,
                "institutionRoles": institution_roles,
                "unitRoles": unit_roles,
                "majors": [
                    {
                        "name": identity["discipline"],
                        "code": None,
                        "catalogScheme": "international_field",
                        "validYear": None,
                    }
                ]
                if identity["discipline"]
                else [],
                "discipline": identity["discipline"] or None,
                "careerTracks": identity["careerTracks"],
                "aliases": [],
                "verificationStatus": verification_status(raw["recommendation"]["infoStatus"]),
                "officialUrl": raw["provenance"]["sourceUrl"] if raw["provenance"]["sourceUrl"].startswith("http") else None,
                "regionalDetails": {
                    "sourceKind": raw["kind"],
                    "identity": identity,
                    "europe": raw.get("europe", {}),
                },
                "sourceRecordIds": [rid],
            },
        )
        europe = raw.get("europe", {})
        intake_label = europe.get("intakeYear") or manifest["scope"]["targetIntake"]
        intake_id = stable_id("intake", f"{program_id}:{intake_label}")
        intake_map[external_key] = intake_id
        legacy = europe.get("legacyProgram") or {}
        availability = europe.get("intakeAvailability", "unknown")
        if availability not in {"open", "closed", "not_published", "verify_current_portal", "unknown"}:
            availability = "unknown"
        scholarship_text = europe.get("costs", {}).get("scholarships", "")
        master_funding = []
        if scholarship_text and "待核" not in scholarship_text:
            master_funding.append(
                {
                    "fundingType": "scholarship",
                    "summary": scholarship_text,
                    "amount": None,
                    "currency": None,
                    "duration": None,
                    "conditions": scholarship_text,
                    "sourceRecordIds": [rid],
                }
            )
        builder.add(
            "intakes",
            {
                "id": intake_id,
                "programId": program_id,
                "intakeLabel": intake_label,
                "academicYear": 2027 if "2027" in intake_label else None,
                "startDate": legacy.get("autumn_term_start_date") or None,
                "availabilityStatus": availability,
                "durationMonths": europe.get("durationMonths") or duration_months(raw["delivery"]["duration"]),
                "attendanceMode": raw["delivery"]["format"] or None,
                "teachingLanguage": legacy.get("teaching_language") or None,
                "campusText": raw["delivery"]["campus"] or None,
                "curriculum": raw["curriculum"],
                "outcomes": raw["outcomes"],
                "funding": master_funding,
                "regionalDetails": {
                    "delivery": raw["delivery"],
                    "admissions": raw["admissions"],
                    "applicationProcess": europe.get("applicationProcess", {}),
                    "workVisa": europe.get("workVisa", {}),
                },
                "sourceRecordIds": [rid],
            },
        )
        links = [("program", program_id), ("intake", intake_id)]
        if identity["college"]:
            links.append(("adminUnit", unit_id))
        links.extend(add_credential(raw, rid, program_id, primary))
        for category, narrative in [
            ("gpa_hard", raw["admissions"]["gpa"]["hardRequirement"]),
            ("gpa_competitive", raw["admissions"]["gpa"]["competitiveReference"]),
        ]:
            rule_id = add_narrative_rule(builder, rid, intake_id, None, category, narrative, "gpa")
            if rule_id:
                links.append(("admissionRule", rule_id))
        for field, category in MASTER_RULE_FIELDS.items():
            rule_id = add_narrative_rule(builder, rid, intake_id, None, category, raw["admissions"].get(field, ""))
            if rule_id:
                links.append(("admissionRule", rule_id))
        recommendation = raw["recommendation"]
        for kind, content, basis in [
            ("recommendation", recommendation["level"], recommendation["infoStatus"]),
            ("lingnan_fit", raw["admissions"].get("lingnanFitAndPreparation", ""), "source admissions analysis"),
            ("risk", recommendation["riskNotes"], recommendation["infoStatus"]),
        ]:
            analysis_id = add_analysis(builder, rid, program_id, intake_id, kind, content, basis, recommendation["infoStatus"])
            if analysis_id:
                links.append(("analysis", analysis_id))
        if dataset == "europe":
            costs = europe.get("costs", {})
            currency = costs.get("currency") or None
            tuition_text = costs.get("tuitionOriginal", "")
            fx_text = costs.get("exchangeRateAndDate", "")
            fx_rate = re.search(r"GBP/CNY\s*([0-9.]+)", fx_text)
            fx_date = re.search(r"20\d{2}-\d{2}-\d{2}", fx_text)
            fx = {
                "rateToCny": float(fx_rate.group(1)) if fx_rate else None,
                "date": fx_date.group() if fx_date else None,
                "sourceText": fx_text,
            } if fx_text else None
            cost_rows = parse_cost_text(
                tuition_text,
                source_record_id=rid,
                intake_id=intake_id,
                default_currency=currency,
                academic_year=intake_label,
                id_prefix=f"{rid}:tuition",
                fx=fx,
            )
            for cost in cost_rows:
                builder.add("costs", cost)
                links.append(("cost", cost["id"]))
            fee_text = europe.get("applicationProcess", {}).get("applicationFeeOriginal", "")
            if fee_text:
                fee_rows = parse_cost_text(
                    fee_text,
                    source_record_id=rid,
                    intake_id=intake_id,
                    default_currency=currency,
                    default_type="application_fee",
                    academic_year=intake_label,
                    id_prefix=f"{rid}:application-fee",
                )
                for cost in fee_rows:
                    builder.add("costs", cost)
                    links.append(("cost", cost["id"]))
            budget_min = costs.get("totalBudgetLowCny")
            budget_estimate = costs.get("totalBudgetCnyEstimate")
            budget_max = costs.get("totalBudgetHighCny")
            if any(value is not None for value in (budget_min, budget_estimate, budget_max)):
                budget_id = stable_id("cost", f"{rid}:total-budget")
                budget_basis = costs.get("budgetBasis", "")
                builder.add(
                    "costs",
                    {
                        "id": budget_id,
                        "intakeId": intake_id,
                        "routeId": None,
                        "costType": "total_budget",
                        "amountMin": budget_min if budget_min is not None else budget_estimate,
                        "amountMax": budget_max,
                        "currency": "CNY",
                        "period": "total",
                        "academicYear": intake_label,
                        "isEstimate": True,
                        "originalText": budget_basis,
                        "fx": fx,
                        "sourceRecordIds": [rid],
                        "applicantGroup": None,
                        "amountStatus": "pending_verification" if "待核" in budget_basis else "published",
                        "label": "总预算估算",
                    },
                )
                links.append(("cost", budget_id))
            budget_living_text = costs.get("budgetBasis", "")
            for clause_index, clause in enumerate(re.split(r"[；;\n]", budget_living_text)):
                clause = clause.strip()
                if not clause or not any(marker in clause for marker in ("生活", "住宿")):
                    continue
                if re.match(r"^(?:生活费(?:用)?|住宿(?:费)?|费用)?(?:汇率|来源|核验日期|状态)\s*[：:]", clause):
                    continue
                cleaned_clause = re.sub(
                    r"[（(]?(?:生活费|住宿(?:费)?|费用)?汇率\s*[：:]\s*(?:20\d{2}-\d{2}-\d{2}\s*)?[A-Z]{3}/[A-Z]{3}\s*\d+(?:\.\d+)?[）)]?",
                    "",
                    clause,
                ).strip()
                if not cleaned_clause or not any(marker in cleaned_clause for marker in ("生活", "住宿")):
                    continue
                living_rows = parse_cost_text(
                    cleaned_clause,
                    source_record_id=rid,
                    intake_id=intake_id,
                    default_type="living",
                    academic_year=intake_label,
                    id_prefix=f"{rid}:budget-living:{clause_index}",
                )
                for cost in living_rows:
                    cost["isEstimate"] = True
                    cost["label"] = "生活/住宿预算参考"
                    builder.add("costs", cost)
                    links.append(("cost", cost["id"]))
            monthly_living = legacy.get("monthly_living_gbp_estimate")
            if monthly_living not in (None, ""):
                living_rows = parse_cost_text(
                    f"GBP {monthly_living}/月",
                    source_record_id=rid,
                    intake_id=intake_id,
                    default_type="living",
                    academic_year=intake_label,
                    id_prefix=f"{rid}:living-estimate",
                )
                for cost in living_rows:
                    cost["isEstimate"] = True
                    cost["label"] = "月生活费估算"
                    cost["originalText"] = f"monthly_living_gbp_estimate={monthly_living}; {costs.get('budgetBasis', '')}"
                    builder.add("costs", cost)
                    links.append(("cost", cost["id"]))
            settling = legacy.get("settling_in_living_gbp_estimate")
            if settling not in (None, ""):
                settling_rows = parse_cost_text(
                    f"GBP {settling}",
                    source_record_id=rid,
                    intake_id=intake_id,
                    default_type="other",
                    academic_year=intake_label,
                    id_prefix=f"{rid}:settling-estimate",
                )
                for cost in settling_rows:
                    cost["period"] = "one_off"
                    cost["isEstimate"] = True
                    cost["label"] = "安置费用估算"
                    cost["originalText"] = f"settling_in_living_gbp_estimate={settling}"
                    builder.add("costs", cost)
                    links.append(("cost", cost["id"]))
        else:
            country = school_by_id[raw["schoolId"]]["country"]
            currency = "USD" if country == "美国" else "CAD"
            tuition_text = raw["delivery"]["tuitionAndCosts2027"]
            cost_rows = parse_cost_text(
                tuition_text,
                source_record_id=rid,
                intake_id=intake_id,
                default_currency=currency,
                academic_year=intake_label,
                id_prefix=f"{rid}:tuition",
            )
            for cost in cost_rows:
                builder.add("costs", cost)
                links.append(("cost", cost["id"]))
        for url in set(extract_urls(raw["provenance"]["sourceUrl"]) + raw["admissions"]["sources"] + raw["outcomes"]["sources"]):
            links.append(("source", builder.source(url)))
        builder.record(dataset, "programs.json", "master", external_key, raw, "formal", links)

    for raw in load_json(directory / "doctoral_programs.json"):
        external_key = raw["id"]
        rid = builder.record_id(dataset, "doctoral_programs.json", external_key)
        institutions = school_institutions[raw["schoolId"]]
        primary = institutions[0]
        program_id = stable_id(
            "program",
            f"{dataset}:{raw['schoolId']}:{normalized_name(raw['name'])}:doctorate:{normalized_name(raw['college'])}",
        )
        program_map[external_key] = program_id
        unit_id = stable_id("admin-unit", f"{primary}:{normalized_name(raw['college'])}")
        builder.add(
            "adminUnits",
            {
                "id": unit_id,
                "institutionId": primary,
                "parentUnitId": None,
                "officialName": raw["college"],
                "unitType": "unknown",
                "validYear": None,
                "details": {},
                "sourceRecordIds": [rid],
            },
        )
        builder.add(
            "programs",
            {
                "id": program_id,
                "officialName": raw["name"],
                "degreeLevel": "doctorate",
                "programType": "research",
                "cultivationPath": "direct_bachelor_doctorate",
                "primaryInstitutionId": primary,
                "institutionRoles": [
                    {"institutionId": item, "role": "primary" if index == 0 else "partner", "sourceRecordIds": [rid]}
                    for index, item in enumerate(institutions)
                ],
                "unitRoles": [{"unitId": unit_id, "role": "administering", "validYear": None, "sourceRecordIds": [rid]}],
                "majors": [{"name": raw["discipline"], "code": None, "catalogScheme": "international_field", "validYear": None}],
                "discipline": raw["discipline"] or None,
                "careerTracks": ["科研升学"],
                "aliases": [],
                "verificationStatus": verification_status(raw["provenance"]["infoStatus"]),
                "officialUrl": raw["provenance"]["sourceUrl"] if raw["provenance"]["sourceUrl"].startswith("http") else None,
                "regionalDetails": {"researchAreas": raw["researchAreas"], "europe": raw.get("europe", {})},
                "sourceRecordIds": [rid],
            },
        )
        europe = raw.get("europe", {})
        intake_label = europe.get("intakeYear") or manifest["scope"]["targetIntake"]
        intake_id = stable_id("intake", f"{program_id}:{intake_label}")
        intake_map[external_key] = intake_id
        funding = [
            {
                "fundingType": "fellowship",
                "summary": raw["funding"]["guaranteeAndDuration"],
                "amount": None,
                "currency": None,
                "duration": raw["funding"]["guaranteeAndDuration"],
                "conditions": raw["funding"]["guaranteeAndDuration"],
                "sourceRecordIds": [rid],
            },
            {
                "fundingType": "stipend",
                "summary": raw["funding"]["tuitionWaiverAndStipend"],
                "amount": None,
                "currency": None,
                "duration": raw["funding"]["guaranteeAndDuration"],
                "conditions": raw["funding"]["tuitionWaiverAndStipend"],
                "sourceRecordIds": [rid],
            },
        ]
        builder.add(
            "intakes",
            {
                "id": intake_id,
                "programId": program_id,
                "intakeLabel": intake_label,
                "academicYear": 2027 if "2027" in intake_label else None,
                "startDate": europe.get("startDate") if "待核" not in europe.get("startDate", "") else None,
                "availabilityStatus": "unknown",
                "durationMonths": duration_months(europe.get("duration", "")),
                "attendanceMode": None,
                "teachingLanguage": None,
                "campusText": None,
                "curriculum": {"researchAreas": raw["researchAreas"]},
                "outcomes": raw["outcomes"],
                "funding": funding,
                "regionalDetails": {"admission": raw["admission"], "europe": europe},
                "sourceRecordIds": [rid],
            },
        )
        qualification = europe.get("qualificationEvidence", {}).get("classification")
        bachelor_status = qualification if qualification in {"explicit", "exception"} else (
            "explicit" if raw["provenance"]["infoStatus"] == "已核验" else "unknown"
        )
        route_id = stable_id("admission-route", f"{intake_id}:bachelor-entry")
        builder.add(
            "admissionRoutes",
            {
                "id": route_id,
                "intakeId": intake_id,
                "routeType": "unknown",
                "officialName": "本科直申路径（正式申请途径按原记录待核）",
                "cultivationPath": "direct_bachelor_doctorate",
                "bachelorEntryStatus": bachelor_status,
                "applicantGroups": [],
                "trackIds": [],
                "verificationStatus": verification_status(raw["provenance"]["infoStatus"]),
                "details": {"qualificationEvidence": europe.get("qualificationEvidence", {})},
                "sourceRecordIds": [rid],
            },
        )
        links = [("program", program_id), ("intake", intake_id), ("admissionRoute", route_id), ("adminUnit", unit_id)]
        for field, category in DOCTORAL_RULE_FIELDS.items():
            rule_id = add_narrative_rule(builder, rid, intake_id, route_id, category, raw["admission"].get(field, ""))
            if rule_id:
                links.append(("admissionRule", rule_id))
        for kind, content in [
            ("lingnan_fit", raw["admission"].get("lingnanResearchFit", "")),
            ("risk", raw["provenance"].get("riskNotes", "")),
        ]:
            analysis_id = add_analysis(builder, rid, program_id, intake_id, kind, content, "source doctoral analysis", raw["provenance"]["infoStatus"])
            if analysis_id:
                links.append(("analysis", analysis_id))
        for url in raw["provenance"]["sources"]:
            links.append(("source", builder.source(url)))
        builder.record(dataset, "doctoral_programs.json", "doctoral", external_key, raw, "formal", links)

    for raw in load_json(directory / "archived_programs.json"):
        external_key = raw["sourceRecordId"]
        rid = builder.record_id(dataset, "archived_programs.json", external_key)
        archive_id = stable_id("archive", f"{dataset}:{raw['id']}")
        source_ids = list(dict.fromkeys(builder.source(url) for url in raw.get("evidenceUrls", []) + extract_urls(raw.get("sourceUrl"))))
        builder.add(
            "archivedRecords",
            {
                "id": archive_id,
                "datasetId": dataset,
                "category": raw["category"],
                "reason": raw["reason"],
                "schoolName": raw["schoolName"],
                "programName": raw["programName"],
                "replacementProgramId": None,
                "sourceRecordIds": [rid],
                "sourceIds": source_ids,
                "rawStatus": raw["kind"],
            },
        )
        links = [("archivedRecord", archive_id)] + [("source", item) for item in source_ids]
        builder.record(dataset, "archived_programs.json", "archive", external_key, raw, "archive", links)

    if dataset == "europe":
        for raw in load_json(directory / "application_rules.json"):
            external_key = raw["id"]
            rid = builder.record_id(dataset, "application_rules.json", external_key)
            intake_id = intake_map.get(raw["programId"])
            if not intake_id:
                review_id = stable_id("review", f"{dataset}:rule-without-program:{external_key}")
                builder.add(
                    "reviewItems",
                    {
                        "id": review_id,
                        "datasetId": dataset,
                        "category": "rule_without_program",
                        "reason": raw["programId"],
                        "sourceRecordIds": [rid],
                        "candidateEntityLinks": [],
                        "status": "open",
                        "details": {},
                    },
                )
                builder.record(dataset, "application_rules.json", "applicationRule", external_key, raw, "review", [("reviewItem", review_id)])
                continue
            strength = "informational"
            if raw["evidenceClass"] == "官方硬性要求":
                strength = "official_hard"
            elif raw["requirementLevel"] == "建议":
                strength = "official_preference"
            elif "历史" in raw["evidenceClass"]:
                strength = "official_history"
            status = "pending_verification" if raw["requirementLevel"] == "待核实" else (
                "published_minimum" if raw["reconciliation"]["isAdmissionGate"] else "published"
            )
            evidence_ids = []
            links = []
            if raw["sources"]:
                source_id = builder.source(raw["sources"][0])
                evidence_id = stable_id("evidence", f"{rid}:rule")
                builder.add(
                    "evidence",
                    {
                        "id": evidence_id,
                        "sourceId": source_id,
                        "excerpt": raw["detail"] or raw["title"],
                        "locator": raw["sourceSection"] or None,
                        "originalLanguage": None,
                        "verificationStatus": "pending" if raw["reconciliation"]["provisional"] else "verified",
                        "checkedAt": raw["checkedOn"],
                        "sourceRecordIds": [rid],
                    },
                )
                evidence_ids.append(evidence_id)
                links.extend([("source", source_id), ("evidence", evidence_id)])
            rule_id = stable_id("application-rule", external_key)
            builder.add(
                "admissionRules",
                {
                    "id": rule_id,
                    "intakeId": intake_id,
                    "routeId": None,
                    "trackId": None,
                    "applicantGroup": raw["applicabilityKey"] or None,
                    "category": raw["category"],
                    "studentField": raw["studentField"] or None,
                    "ruleStrength": strength,
                    "valueStatus": status,
                    "operator": raw["comparison"] or None,
                    "valueNumber": raw["thresholdNumber"],
                    "valueText": raw["thresholdText"] or raw["detail"],
                    "valueUnit": raw["thresholdUnit"],
                    "scale": None,
                    "alternativeGroup": raw["alternativeGroup"],
                    "alternativeOption": raw["alternativeOption"],
                    "exceptions": raw["applicability"],
                    "applicability": raw["applicability"],
                    "stage": raw["stage"],
                    "systemAction": raw["systemAction"],
                    "provisional": raw["reconciliation"]["provisional"],
                    "reconciliationStatus": raw["reconciliation"]["status"],
                    "reviewStatus": "pending" if raw["reconciliation"]["provisional"] else "approved",
                    "executable": False,
                    "narrative": raw["detail"],
                    "sourceRecordIds": [rid],
                    "evidenceIds": evidence_ids,
                },
            )
            links.append(("admissionRule", rule_id))
            builder.record(dataset, "application_rules.json", "applicationRule", external_key, raw, "formal", links)

        for raw in load_json(directory / "cases_and_partnerships.json"):
            external_key = raw["id"]
            rid = builder.record_id(dataset, "cases_and_partnerships.json", external_key)
            case_id = stable_id("case", external_key)
            program_id = program_map.get(raw.get("programId"))
            candidate_id = program_map.get(raw.get("candidateProgramId"))
            if program_id and candidate_id:
                candidate_id = None
            evidence_class = "third_party_case"
            if raw["evidenceType"] == "合作":
                evidence_class = "partnership"
            elif raw["relationshipType"] == "岭院本科升学":
                evidence_class = "public_progression"
            elif "官方" in raw.get("evidenceClass", ""):
                evidence_class = "official_history"
            source_ids = [builder.source(url, source_type="third_party" if evidence_class == "third_party_case" else "official") for url in raw["sources"]]
            builder.add(
                "caseRecords",
                {
                    "id": case_id,
                    "institutionId": school_institutions.get(raw.get("schoolId"), [None])[0],
                    "programId": program_id,
                    "candidateProgramId": candidate_id,
                    "evidenceType": raw["evidenceType"],
                    "evidenceClass": evidence_class,
                    "verificationStatus": verification_status(raw["verificationStatus"]),
                    "summary": raw["summary"],
                    "backgroundDetails": {
                        "undergraduateBackground": raw["undergraduateBackground"],
                        "academicScore": raw["academicScore"],
                        "languages": raw["languages"],
                        "standardizedTests": raw["standardizedTests"],
                        "experience": raw["experience"],
                        "candidateExternalId": raw.get("candidateProgramId"),
                        "legacyEvidenceId": raw.get("legacyEvidenceId"),
                    },
                    "overlapCaseIds": [stable_id("case", item) for item in raw.get("overlapWithLegacyCaseIds", [])],
                    "sourceRecordIds": [rid],
                    "sourceIds": source_ids,
                },
            )
            links = [("caseRecord", case_id)] + [("source", item) for item in source_ids]
            builder.record(dataset, "cases_and_partnerships.json", "caseOrPartnership", external_key, raw, "analysis", links)

    for filename in ["scope_and_sources.json", "base_summary.json"]:
        for index, raw in enumerate(load_json(directory / filename)):
            external_key = f"{index}:{raw.get('topic') or raw.get('metric') or index}"
            builder.record(dataset, filename, "metadataItem", external_key, raw, "analysis")
    for filename in ["manifest.json", "taxonomies.json", "data_quality.json", "field_mapping.json"]:
        raw = load_json(directory / filename)
        builder.record(dataset, filename, "metadata", filename, raw, "derived_only")
