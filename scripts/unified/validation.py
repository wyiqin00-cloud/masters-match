from __future__ import annotations

from collections import Counter, defaultdict

from .common import COLLECTIONS, content_hash


ENTITY_COLLECTIONS = {
    "source": "sources",
    "institution": "institutions",
    "adminUnit": "adminUnits",
    "program": "programs",
    "track": "tracks",
    "credential": "credentials",
    "programCredential": "programCredentials",
    "intake": "intakes",
    "admissionRoute": "admissionRoutes",
    "admissionEvent": "admissionEvents",
    "admissionRule": "admissionRules",
    "cost": "costs",
    "evidence": "evidence",
    "analysis": "analyses",
    "caseRecord": "caseRecords",
    "archivedRecord": "archivedRecords",
    "reviewItem": "reviewItems",
}


def reconciliation_summary(dataset):
    raw_by_dataset = defaultdict(Counter)
    raw_status = defaultdict(Counter)
    for record in dataset["sourceRecords"]:
        raw_by_dataset[record["datasetId"]][record["collection"]] += 1
        raw_status[record["datasetId"]][record["publicationStatus"]] += 1
    rules = dataset["admissionRules"]
    costs = dataset["costs"]
    record_datasets = {record["id"]: record["datasetId"] for record in dataset["sourceRecords"]}
    costs_by_dataset = defaultdict(Counter)
    for cost in costs:
        dataset_id = record_datasets[cost["sourceRecordIds"][0]]
        costs_by_dataset[dataset_id]["rows"] += 1
        if cost["amountMin"] is not None or cost["amountMax"] is not None:
            costs_by_dataset[dataset_id]["numeric"] += 1
        else:
            costs_by_dataset[dataset_id]["textOnly"] += 1
    asia_entry_records = [
        record
        for record in dataset["sourceRecords"]
        if record["datasetId"] == "asia-oceania"
        and record["collection"] == "data/entry/programs.csv"
    ]
    asia_program_ids = {
        link["entityId"]
        for record in asia_entry_records
        for link in record["canonicalLinks"]
        if link["entityType"] == "program"
    }
    asia_route_ids = {
        link["entityId"]
        for record in asia_entry_records
        for link in record["canonicalLinks"]
        if link["entityType"] == "admissionRoute"
    }
    return {
        "rawByDataset": {
            dataset_id: dict(sorted(counts.items()))
            for dataset_id, counts in sorted(raw_by_dataset.items())
        },
        "rawPublicationStatus": {
            dataset_id: dict(sorted(counts.items()))
            for dataset_id, counts in sorted(raw_status.items())
        },
        "canonical": {
            name: len(dataset[name])
            for name in COLLECTIONS
            if name not in {"datasets", "sourceRecords"}
        },
        "programsByDegreeLevel": dict(
            sorted(Counter(item["degreeLevel"] for item in dataset["programs"]).items())
        ),
        "ruleExecution": {
            "provisional": sum(item["provisional"] for item in rules),
            "executable": sum(item["executable"] for item in rules),
            "pendingReview": sum(item["reviewStatus"] == "pending" for item in rules),
            "conflictOrSnapshotReview": sum(
                item["reconciliationStatus"] in {"conflict", "snapshot_review"}
                for item in rules
            ),
        },
        "costCoverage": {
            "withOriginalAmount": sum(
                item["amountMin"] is not None or item["amountMax"] is not None for item in costs
            ),
            "amountUnknown": sum(
                item["amountMin"] is None and item["amountMax"] is None for item in costs
            ),
            "publishedNumeric": sum(
                item["amountStatus"] == "published"
                and (item["amountMin"] is not None or item["amountMax"] is not None)
                for item in costs
            ),
            "pendingNumeric": sum(
                item["amountStatus"] == "pending_verification"
                and (item["amountMin"] is not None or item["amountMax"] is not None)
                for item in costs
            ),
            "routeScoped": sum(item["routeId"] is not None for item in costs),
            "byType": dict(sorted(Counter(item["costType"] for item in costs).items())),
            "byStatus": dict(sorted(Counter(item["amountStatus"] for item in costs).items())),
            "byDataset": {
                dataset_id: dict(sorted(counts.items()))
                for dataset_id, counts in sorted(costs_by_dataset.items())
            },
        },
        "asiaOceaniaEntry": {
            "rawPathRows": len(asia_entry_records),
            "canonicalPrograms": len(asia_program_ids),
            "formalAdmissionRoutes": len(asia_route_ids),
        },
        "credentialCoverage": {
            "confirmedRelations": len(dataset["programCredentials"]),
            "relationsNeedingAwardVerification": sum(
                "待" in (item["conditions"] or "")
                for item in dataset["programCredentials"]
            ),
            "programsWithoutCredentialRelation": len(dataset["programs"])
            - len({item["programId"] for item in dataset["programCredentials"]}),
        },
    }


def validate_dataset(dataset):
    errors = []
    indices = {}
    for collection in COLLECTIONS:
        if collection == "datasets":
            continue
        index = {}
        for item in dataset[collection]:
            item_id = item["id"]
            if item_id in index:
                errors.append(f"duplicate ID in {collection}: {item_id}")
            index[item_id] = item
        indices[collection] = index

    records = indices["sourceRecords"]
    for record in dataset["sourceRecords"]:
        if record["contentHash"] != content_hash(record["rawPayload"]):
            errors.append(f"raw content hash mismatch: {record['id']}")
        if record["publicationStatus"] == "formal" and not record["canonicalLinks"]:
            errors.append(f"formal record has no canonical link: {record['id']}")
        if record["publicationStatus"] != "formal":
            for link in record["canonicalLinks"]:
                if link["entityType"] in {"program", "intake", "admissionRoute", "track"}:
                    errors.append(
                        f"non-formal record publishes program: {record['id']} -> {link['entityType']}"
                    )
        for link in record["canonicalLinks"]:
            collection = ENTITY_COLLECTIONS.get(link["entityType"])
            if not collection:
                errors.append(f"unknown canonical link type: {record['id']} {link['entityType']}")
            elif link["entityId"] not in indices[collection]:
                errors.append(f"missing canonical link target: {record['id']} -> {link['entityId']}")

    for collection in COLLECTIONS:
        if collection in {"datasets", "sourceRecords", "sources"}:
            continue
        for item in dataset[collection]:
            for rid in item.get("sourceRecordIds", []):
                if rid not in records:
                    errors.append(f"unknown sourceRecordId on {collection}/{item['id']}: {rid}")

    def require(collection, item, field, target_collection, nullable=True):
        value = item.get(field)
        if value is None and nullable:
            return
        if value not in indices[target_collection]:
            errors.append(f"missing {target_collection} reference: {collection}/{item['id']} {field}={value}")

    for item in dataset["adminUnits"]:
        require("adminUnits", item, "institutionId", "institutions", False)
        require("adminUnits", item, "parentUnitId", "adminUnits")
    for item in dataset["programs"]:
        require("programs", item, "primaryInstitutionId", "institutions")
        for role in item["institutionRoles"]:
            if role["institutionId"] not in indices["institutions"]:
                errors.append(f"missing institution role target: program/{item['id']}")
        for role in item["unitRoles"]:
            if role["unitId"] not in indices["adminUnits"]:
                errors.append(f"missing unit role target: program/{item['id']}")
    for item in dataset["tracks"]:
        require("tracks", item, "programId", "programs", False)
    for item in dataset["credentials"]:
        require("credentials", item, "awardingInstitutionId", "institutions")
    for item in dataset["programCredentials"]:
        require("programCredentials", item, "programId", "programs", False)
        require("programCredentials", item, "credentialId", "credentials", False)
        require("programCredentials", item, "intakeId", "intakes")
    for item in dataset["intakes"]:
        require("intakes", item, "programId", "programs", False)
    for item in dataset["admissionRoutes"]:
        require("admissionRoutes", item, "intakeId", "intakes", False)
        for track_id in item["trackIds"]:
            if track_id not in indices["tracks"]:
                errors.append(f"missing route track: {item['id']} -> {track_id}")
    for item in dataset["admissionEvents"]:
        require("admissionEvents", item, "routeId", "admissionRoutes", False)
    for item in dataset["admissionRules"]:
        require("admissionRules", item, "intakeId", "intakes", False)
        require("admissionRules", item, "routeId", "admissionRoutes")
        require("admissionRules", item, "trackId", "tracks")
        if item["routeId"]:
            route = indices["admissionRoutes"].get(item["routeId"])
            if route and route["intakeId"] != item["intakeId"]:
                errors.append(
                    f"route {route['id']} does not belong to intake {item['intakeId']}"
                )
        if item["trackId"]:
            track = indices["tracks"].get(item["trackId"])
            intake = indices["intakes"].get(item["intakeId"])
            if track and intake and track["programId"] != intake["programId"]:
                errors.append(f"track does not belong to rule program: {item['id']}")
        for evidence_id in item["evidenceIds"]:
            if evidence_id not in indices["evidence"]:
                errors.append(f"missing rule evidence: {item['id']} -> {evidence_id}")
        if item["executable"] and (
            item["ruleStrength"] != "official_hard"
            or item["reviewStatus"] != "approved"
            or item["provisional"]
            or item["reconciliationStatus"] in {"conflict", "snapshot_review"}
        ):
            errors.append(f"non-approved rule is executable: {item['id']}")
    for item in dataset["costs"]:
        require("costs", item, "intakeId", "intakes", False)
        require("costs", item, "routeId", "admissionRoutes")
        if item["routeId"]:
            route = indices["admissionRoutes"].get(item["routeId"])
            if route and route["intakeId"] != item["intakeId"]:
                errors.append(
                    f"cost route {route['id']} does not belong to intake {item['intakeId']}"
                )
    for item in dataset["evidence"]:
        require("evidence", item, "sourceId", "sources", False)
    for item in dataset["analyses"]:
        require("analyses", item, "programId", "programs", False)
        require("analyses", item, "intakeId", "intakes")
    for item in dataset["caseRecords"]:
        require("caseRecords", item, "institutionId", "institutions")
        require("caseRecords", item, "programId", "programs")
        require("caseRecords", item, "candidateProgramId", "programs")
        for source_id in item["sourceIds"]:
            if source_id not in indices["sources"]:
                errors.append(f"missing case source: {item['id']} -> {source_id}")
        for overlap_id in item["overlapCaseIds"]:
            if overlap_id not in indices["caseRecords"]:
                errors.append(f"missing overlap case: {item['id']} -> {overlap_id}")
    for item in dataset["archivedRecords"]:
        require("archivedRecords", item, "replacementProgramId", "programs")
        for source_id in item["sourceIds"]:
            if source_id not in indices["sources"]:
                errors.append(f"missing archive source: {item['id']} -> {source_id}")
    for item in dataset["reviewItems"]:
        for link in item["candidateEntityLinks"]:
            collection = ENTITY_COLLECTIONS.get(link["entityType"])
            if not collection or link["entityId"] not in indices[collection]:
                errors.append(f"missing review candidate link: {item['id']}")
    return sorted(set(errors))
