"""Review metadata belongs to a single APAC evidence block, never its intake."""
from datetime import date


def evidence_status(raw):
    if "fieldReview" in raw:
        partial = raw["fieldReview"]
        confirmed = partial.get("confirmed") if isinstance(partial, dict) else None
        if not isinstance(confirmed, dict) or not confirmed or not confirmed.keys() <= raw["fields"].keys():
            raise ValueError("Invalid reviewed fields")
        if not all(isinstance(v, str) and v.strip() for v in confirmed.values()):
            raise ValueError("Missing field review conclusion")
        if not partial.get("reviewerId") or partial.get("reference") != raw["source"]:
            raise ValueError("Untraceable field review")
        if not date.fromisoformat(raw["checked"]) <= date.fromisoformat(partial["reviewedAt"]) <= date.today():
            raise ValueError("Invalid field review date")
    review = raw.get("humanReview")
    if review is not None and not isinstance(review, dict):
        raise ValueError("Invalid humanReview")
    decision = (review or {}).get("decision")
    status = raw.get("verificationStatus", decision or "pending")
    if status not in ("pending", "unknown", "conflict", "verified"):
        raise ValueError(f"Invalid evidence status: {status}")
    if review is not None and decision != status:
        raise ValueError("Review decision and evidence status disagree")
    if status == "verified":
        for key in ("reviewerId", "reviewedAt", "reference"):
            value = (review or {}).get(key)
            if not isinstance(value, str) or not value.strip():
                raise ValueError(f"Missing human review {key}")
        if not date.fromisoformat(raw["checked"]) <= date.fromisoformat(review["reviewedAt"]) <= date.today():
            raise ValueError("Review date outside evidence history")
    return status
