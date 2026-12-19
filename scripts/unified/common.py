from __future__ import annotations

import hashlib
import json
import re
import unicodedata
import uuid
from pathlib import Path
from urllib.parse import urlparse


COLLECTIONS = [
    "datasets",
    "sourceRecords",
    "institutions",
    "adminUnits",
    "programs",
    "tracks",
    "credentials",
    "programCredentials",
    "intakes",
    "admissionRoutes",
    "admissionEvents",
    "admissionRules",
    "costs",
    "sources",
    "evidence",
    "analyses",
    "caseRecords",
    "archivedRecords",
    "reviewItems",
]

DATASETS = {
    "north-america": {
        "id": "north-america",
        "regionCode": "north_america",
        "sourceBranch": "data/nor_am",
        "sourceCommit": "0c3ca4266ab12bc16918db71d5c99ad60eb47dd9",
        "sourceSystem": "Feishu Bitable",
        "schemaVersion": "1.0.0",
    },
    "europe": {
        "id": "europe",
        "regionCode": "europe",
        "sourceBranch": "data/europe",
        "sourceCommit": "8763ca6ef3687d7bca9ad9fd920bf76884f0198e",
        "sourceSystem": "Excel + historical CSV",
        "schemaVersion": "1.0.0-europe.1",
    },
    "asia-oceania": {
        "id": "asia-oceania",
        "regionCode": "asia_oceania",
        "sourceBranch": "data/asia-oceania",
        "sourceCommit": "3b206e640fa0f3072907eb86f2f3e42afa8f5f58",
        "sourceSystem": "CSV + Markdown + evidence JSON",
        "schemaVersion": "2026-12-18",
    },
}

URL_RE = re.compile(r"https?://[^\s\]\[<>）】\"']+")


def stable_id(kind: str, key: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"masters-match:{kind}:{key}"))


def canonical_json(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def content_hash(value) -> str:
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def normalized_name(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).casefold()
    return re.sub(r"[^\w]+", "-", value, flags=re.UNICODE).strip("-")


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def extract_urls(value) -> list[str]:
    if not isinstance(value, str):
        return []
    return [url.rstrip(".,;:!?)]}，。；") for url in URL_RE.findall(value)]


def verification_status(value: str | None) -> str:
    text = value or ""
    if "冲突" in text:
        return "conflict"
    if "已核验" in text or "已核实" in text or text == "explicit":
        return "verified"
    if "待核" in text or "未核验" in text:
        return "pending"
    return "unknown"


def value_status(value: str | None) -> str:
    text = (value or "").strip()
    if not text:
        return "missing"
    if "不适用" in text:
        return "not_applicable"
    if any(marker in text for marker in ("待核", "未核验")):
        return "pending_verification"
    if any(marker in text for marker in ("未获取", "未找到", "无法访问", "未确认")):
        return "unknown"
    if any(marker in text for marker in ("官网未公开", "官网未公布", "未公布", "未单列")):
        return "not_published"
    if any(
        marker in text
        for marker in (
            "无官方最低GPA",
            "无官方最低 GPA",
            "无强制",
            "非必需",
            "可选非必需",
            "不要求工作经验",
            "官网未设本科专业限制",
            "无固定先修课清单",
        )
    ):
        return "none_required"
    if "成绩优秀" in text and not re.search(r"\d", text):
        return "qualitative_only"
    return "published"


def merge_values(old, new):
    if old == new:
        return old
    if isinstance(old, list) and isinstance(new, list):
        result = list(old)
        seen = {canonical_json(item) for item in result}

        def identity(item):
            if not isinstance(item, dict):
                return None
            if "unitId" in item and "role" in item:
                return "unit-role", item["unitId"], item["role"], item.get("validYear")
            if "institutionId" in item and "role" in item:
                return "institution-role", item["institutionId"], item["role"]
            if "entityType" in item and "entityId" in item:
                return "canonical-link", item["entityType"], item["entityId"]
            if "name" in item and "nameType" in item:
                return "alias", item["name"], item["nameType"], item.get("language")
            if "listName" in item and "year" in item:
                return "ranking", item["listName"], item["year"]
            return None

        for item in new:
            key = canonical_json(item)
            if key in seen:
                continue
            item_identity = identity(item)
            existing_index = next(
                (
                    index
                    for index, existing in enumerate(result)
                    if item_identity is not None and identity(existing) == item_identity
                ),
                None,
            )
            if existing_index is not None:
                result[existing_index] = merge_values(result[existing_index], item)
                seen.add(canonical_json(result[existing_index]))
            else:
                result.append(item)
                seen.add(key)
        return result
    if isinstance(old, dict) and isinstance(new, dict):
        result = dict(old)
        for key, value in new.items():
            result[key] = merge_values(result[key], value) if key in result else value
        return result
    if old is None:
        return new
    if new is None:
        return old
    if {old, new} == {"verified", "pending"}:
        return "pending"
    if {old, new} == {"verified", "unknown"}:
        return "pending"
    if old == "待核验" and isinstance(new, str):
        return new
    if new == "待核验" and isinstance(old, str):
        return old
    raise ValueError(f"Cannot merge canonical values: {old!r} != {new!r}")


class Builder:
    def __init__(self):
        self.data = {"schemaVersion": "1.0.0", **{name: [] for name in COLLECTIONS}}
        self._indices = {name: {} for name in COLLECTIONS}
        self._record_ids = set()
        self._source_by_url = {}

    def add(self, collection: str, entity: dict):
        index = self._indices[collection]
        entity_id = entity["id"]
        if entity_id in index:
            current = index[entity_id]
            if collection == "adminUnits" and current["officialName"] != entity["officialName"]:
                variant = entity["officialName"]
                entity = dict(entity)
                entity["officialName"] = current["officialName"]
                entity["details"] = {
                    **entity["details"],
                    "nameVariants": entity["details"].get("nameVariants", []) + [variant],
                }
            merged = merge_values(current, entity)
            index[entity_id] = merged
            self.data[collection][self.data[collection].index(current)] = merged
            return merged
        index[entity_id] = entity
        self.data[collection].append(entity)
        return entity

    def record_id(self, dataset: str, collection: str, external_key: str) -> str:
        return stable_id("source-record", f"{dataset}:{collection}:{external_key}")

    def record(
        self,
        dataset: str,
        collection: str,
        external_type: str,
        external_key: str,
        raw_payload: dict,
        publication_status: str,
        links: list[tuple[str, str]] | None = None,
    ) -> str:
        record_id = self.record_id(dataset, collection, external_key)
        if record_id in self._record_ids:
            raise ValueError(f"Duplicate source record: {dataset}/{collection}/{external_key}")
        self._record_ids.add(record_id)
        entity = {
            "id": record_id,
            "datasetId": dataset,
            "collection": collection,
            "externalType": external_type,
            "externalKey": external_key,
            "rawPayload": raw_payload,
            "contentHash": content_hash(raw_payload),
            "canonicalLinks": [
                {"entityType": entity_type, "entityId": entity_id}
                for entity_type, entity_id in links or []
            ],
            "publicationStatus": publication_status,
        }
        self.data["sourceRecords"].append(entity)
        return record_id

    def add_link(self, record_id: str, entity_type: str, entity_id: str):
        record = next(item for item in self.data["sourceRecords"] if item["id"] == record_id)
        link = {"entityType": entity_type, "entityId": entity_id}
        if link not in record["canonicalLinks"]:
            record["canonicalLinks"].append(link)

    def source(
        self,
        url: str,
        external_id: str | None = None,
        source_type: str = "official",
        title: str | None = None,
    ) -> str:
        source_id = stable_id("source", url)
        entity = {
            "id": source_id,
            "url": url,
            "host": urlparse(url).netloc,
            "externalIds": [external_id] if external_id else [],
            "title": title,
            "sourceType": source_type,
            "publishedAt": None,
            "checkedAt": None,
            "details": {},
        }
        if source_id in self._source_by_url:
            existing = self._source_by_url[source_id]
            external_ids = list(existing["externalIds"])
            if external_id and external_id not in external_ids:
                external_ids.append(external_id)
                existing["externalIds"] = external_ids
            if existing["sourceType"] != "official" and source_type == "official":
                existing["sourceType"] = "official"
            if not existing["title"] and title:
                existing["title"] = title
            return source_id
        self._source_by_url[source_id] = entity
        self.add("sources", entity)
        return source_id

    def finish(self):
        for collection in COLLECTIONS:
            if collection == "datasets":
                self.data[collection].sort(key=lambda item: item["id"])
            elif collection == "sourceRecords":
                self.data[collection].sort(
                    key=lambda item: (item["datasetId"], item["collection"], item["externalKey"])
                )
                for item in self.data[collection]:
                    item["canonicalLinks"].sort(
                        key=lambda link: (link["entityType"], link["entityId"])
                    )
            elif collection == "sources":
                self.data[collection].sort(key=lambda item: item["url"])
                for item in self.data[collection]:
                    item["externalIds"].sort()
            else:
                self.data[collection].sort(key=lambda item: item["id"])
        return self.data
