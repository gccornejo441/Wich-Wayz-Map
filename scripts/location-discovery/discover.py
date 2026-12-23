import argparse
import csv
import hashlib
import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlsplit

PILOT_BBOX = (-79.15, 35.55, -78.40, 36.15)
SPECIALISTS = {
    "sandwich_shop", "sandwich_restaurant", "sandwiches", "deli", "delicatessen",
    "cheesesteak_restaurant", "sub_shop", "banh_mi_shop", "banh_mi_restaurant",
}
NAME_SIGNAL = re.compile(r"\b(?:sandwich(?:es)?|deli|delicatessen|hoagies?|cheesesteaks?|subs|banh mi|panini)\b")
FOOD_SIGNAL = re.compile(r"restaurant|eatery|food|cafe|bakery|deli|sandwich|cheesesteak|banh_mi|grocery")
KNOWN_CHAINS = {
    "arbys", "au bon pain", "blimpie", "charleys cheesesteaks",
    "corner bakery cafe", "dunkin", "einstein bros bagels", "firehouse subs",
    "jersey mikes", "jersey mikes subs", "jimmie johns", "jimmy johns",
    "mcalisters deli", "panera", "panera bread", "potbelly", "pret a manger",
    "quiznos", "schlotzskys", "subway", "togo", "togos", "wich wich",
    "capriottis", "penn station east coast subs", "penn station",
    "honey baked ham", "the honey baked ham company", "jasons deli", "jason's deli",
    "charleys philly steaks", "which wich superior sandwiches", "grouchos deli",
    "roly poly", "roly poly sandwiches", "pita pit", "primohoagies", "american deli", "which wich",
}
FIELDS = [
    "source_id", "source_release", "shop_name", "address", "city", "state", "zip",
    "country", "latitude", "longitude", "website_url", "source_categories",
    "source_datasets", "source_licenses", "source_provenance", "source_confidence", "brand_name", "operating_status",
    "sandwich_evidence", "menu_evidence_url", "observed_brand_locations",
    "chain_attestation", "estimated_location_count", "eligibility_confirmed",
    "duplicate_status", "duplicate_matches", "screening_confidence", "review_status",
    "decision", "review_reasons",
]


def clean(value):
    return " ".join(str(value or "").split())


def key(value):
    value = unicodedata.normalize("NFKD", clean(value).casefold())
    value = "".join(c for c in value if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^a-z0-9 ]", "", value.replace("&", " and ")).split())


def address_key(value):
    normalized = key(value)
    for short, long in {"st": "street", "rd": "road", "ave": "avenue",
                        "blvd": "boulevard", "dr": "drive", "ln": "lane"}.items():
        normalized = re.sub(rf"\b{short}\b", long, normalized)
    return normalized


def obj(value):
    return value if isinstance(value, dict) else {}


def seq(value):
    return value if isinstance(value, list) else []


def safe_url(value):
    value = clean(value)
    try:
        parts = urlsplit(value)
        if parts.scheme in {"http", "https"} and parts.hostname and not parts.username and not parts.password:
            return value
    except ValueError:
        pass
    return ""


def coordinates(lon, lat):
    if isinstance(lon, bool) or isinstance(lat, bool):
        return None
    try:
        lon, lat = float(lon), float(lat)
    except (ValueError, TypeError):
        return None
    if not (math.isfinite(lon) and math.isfinite(lat) and -180 <= lon <= 180 and -90 <= lat <= 90):
        return None
    return lon, lat


def in_bbox(point, bbox):
    return point is not None and bbox[0] <= point[0] <= bbox[2] and bbox[1] <= point[1] <= bbox[3]


def distance_m(a, b):
    dlon, dlat = (math.radians(b[i] - a[i]) for i in (0, 1))
    h = math.sin(dlat / 2) ** 2 + math.cos(math.radians(a[1])) * math.cos(math.radians(b[1])) * math.sin(dlon / 2) ** 2
    return 12742000 * math.asin(min(1, math.sqrt(h)))


def flatten(feature, release):
    p = obj(feature.get("properties"))
    taxonomy = obj(p.get("taxonomy"))
    cats = sorted({clean(x) for x in [taxonomy.get("primary"), p.get("basic_category"),
                                     *seq(taxonomy.get("hierarchy")), *seq(taxonomy.get("alternates"))] if clean(x)})
    geometry = obj(feature.get("geometry"))
    point = seq(geometry.get("coordinates"))
    point = coordinates(*point[:2]) if geometry.get("type") == "Point" and len(point) >= 2 else None
    addresses = seq(p.get("addresses"))
    a = obj(addresses[0]) if addresses else {}
    brand = obj(p.get("brand"))
    name = clean(obj(p.get("names")).get("primary"))
    website = next((u for x in seq(p.get("websites")) if (u := safe_url(x))), "")
    region = clean(a.get("region")).upper().removeprefix("US-")
    confidence = p.get("confidence")
    if not isinstance(confidence, (int, float)) or isinstance(confidence, bool) or not 0 <= confidence <= 1:
        confidence = None
    return {
        "source_id": clean(p.get("id") or feature.get("id")), "source_release": release,
        "shop_name": name, "address": clean(a.get("freeform")), "city": clean(a.get("locality")),
        "state": region, "zip": clean(a.get("postcode")), "country": clean(a.get("country")).upper(),
        "longitude": point[0] if point else None, "latitude": point[1] if point else None,
        "website_url": website, "source_categories": cats,
        "source_datasets": sorted({clean(obj(s).get("dataset")) for s in seq(p.get("sources")) if clean(obj(s).get("dataset"))}),
        "source_licenses": sorted({clean(obj(s).get("license")) for s in seq(p.get("sources")) if clean(obj(s).get("license"))}),
        "source_provenance": [{"dataset": dataset, "license": license} for dataset, license in sorted({(clean(obj(s).get("dataset")), clean(obj(s).get("license"))) for s in seq(p.get("sources")) if clean(obj(s).get("dataset")) or clean(obj(s).get("license"))})],
        "source_confidence": confidence, "brand_name": clean(obj(brand.get("names")).get("primary")),
        "operating_status": clean(p.get("operating_status")), "multiple_addresses": len(addresses) > 1,
    }


def canonical_address(row):
    parts = (address_key(row.get("address")), key(row.get("city")), key(row.get("state")), key(row.get("zip"))[:5])
    return parts if all(parts) else None


def row_point(row):
    return coordinates(row.get("longitude"), row.get("latitude"))


def identity(row):
    return key(row.get("shop_name")), canonical_address(row)


def brand_key(row):
    return key(row.get("brand_name") or row.get("shop_name"))


def known_chain(row):
    for name in (key(row["shop_name"]), key(row["brand_name"])):
        if name in KNOWN_CHAINS or any(name.startswith(brand + " ") for brand in KNOWN_CHAINS if len(brand) >= 6):
            return True
    return False


def assess(features, release, bbox, evidence=None, inventory=None, near_m=100):
    evidence, inventory = evidence or {}, inventory or []
    rows = [flatten(f, release) for f in features]
    rows.sort(key=lambda r: (r["source_id"], json.dumps(r, sort_keys=True)))
    brand_locations = defaultdict(set)
    for r in rows:
        if in_bbox(row_point(r), bbox) and brand_key(r) and r["source_id"]:
            addr = canonical_address(r)
            if addr:
                brand_locations[brand_key(r)].add(addr)
    indexes = defaultdict(list)
    source_index = defaultdict(list)
    for r in inventory:
        if key(r.get("shop_name")):
            indexes[key(r["shop_name"])].append(("inventory", r))
        if clean(r.get("source_id")):
            source_index[clean(r["source_id"])].append(("inventory", r))
    output = []
    for row in rows:
        point = row_point(row)
        name, addr = identity(row)
        source_id = row["source_id"]
        cats = row["source_categories"]
        food = any(FOOD_SIGNAL.search(c) for c in cats)
        specialist = bool(SPECIALISTS.intersection(cats))
        name_signal = bool(NAME_SIGNAL.search(name))
        supplied = obj(evidence.get(source_id))
        menu_url = safe_url(supplied.get("menu_url"))
        menu_note = clean(supplied.get("sandwich_note"))
        menu = bool(menu_url and menu_note)
        observed = len(brand_locations[brand_key(row)])
        reasons = []
        decision = "review"
        if not food and not specialist:
            decision, reasons = "excluded", ["not_food_business"]
        elif not (specialist or name_signal or menu):
            decision, reasons = "excluded", ["no_sandwich_evidence"]
        elif known_chain(row) or observed >= 10 or supplied.get("chain_attestation") == "yes" or supplied.get("estimated_location_count") == "gte10" or supplied.get("brand_status") == "blocked":
            decision, reasons = "excluded", ["chain_franchise_or_10_plus_brand"]
        elif row["operating_status"] == "permanently_closed":
            decision, reasons = "excluded", ["permanently_closed"]
        elif not in_bbox(point, bbox):
            decision, reasons = "excluded", ["invalid_or_outside_coordinates"]
        else:
            if not specialist and not menu:
                reasons.append("confirm_sandwich_menu")
            if menu:
                reasons.append("verify_reviewer_supplied_menu_evidence")
            if not source_id or not name or not addr or row["country"] != "US" or not re.fullmatch(r"[A-Z]{2}", row["state"]) or not re.fullmatch(r"\d{5}(?:-?\d{4})?", row["zip"]):
                reasons.append("incomplete_or_invalid_address_identity")
            if row["multiple_addresses"]:
                reasons.append("confirm_address_for_point")
            if row["source_confidence"] is None or row["source_confidence"] < 0.75:
                reasons.append("check_source_confidence")
            if row["operating_status"] != "open":
                reasons.append("confirm_operating_status")
            reasons.extend(["verify_independence_and_total_brand_locations", "verify_source_license_and_app_categories"])
        matches = []
        status = "new" if inventory else "inventory_not_checked"
        for origin, other in source_index.get(source_id, []) if source_id else []:
            matches.append(f"{origin}:{clean(other.get('source_id'))}")
            status = "exact_duplicate"
        for origin, other in indexes.get(name, []) if name else []:
            other_addr = canonical_address(other)
            other_point = row_point(other)
            match = f"{origin}:{clean(other.get('source_id') or other.get('location_id') or other.get('shop_name'))}"
            if addr and addr == other_addr:
                status = "exact_duplicate"
                matches.append(match)
            elif point and other_point and distance_m(point, other_point) <= near_m:
                if status != "exact_duplicate":
                    status = "probable_duplicate"
                matches.append(match)
        if status in {"exact_duplicate", "probable_duplicate"}:
            reasons.append(status)
        row.pop("multiple_addresses")
        complete = bool(source_id and name and addr and row["country"] == "US" and re.fullmatch(r"[A-Z]{2}", row["state"]) and re.fullmatch(r"\d{5}(?:-?\d{4})?", row["zip"]))
        high_screen = specialist and complete and row["source_confidence"] is not None and row["source_confidence"] >= 0.75 and row["operating_status"] == "open" and status == "new"
        screening_confidence = "high" if high_screen else "medium" if (specialist or name_signal) else "low"
        review_status = "excluded" if decision == "excluded" else "duplicate_review" if status in {"exact_duplicate", "probable_duplicate"} else "manual_review_required"
        row.update({
            "sandwich_evidence": "specialist_category" if specialist else "reviewer_menu_note" if menu else "name_signal" if name_signal else "none",
            "menu_evidence_url": menu_url if menu else "", "observed_brand_locations": observed,
            "chain_attestation": "yes" if known_chain(row) or supplied.get("chain_attestation") == "yes" else "unsure",
            "estimated_location_count": "gte10" if observed >= 10 or supplied.get("estimated_location_count") == "gte10" else "unsure",
            "eligibility_confirmed": False, "duplicate_status": status,
            "duplicate_matches": sorted(set(matches)), "screening_confidence": screening_confidence,
            "review_status": review_status, "decision": decision, "review_reasons": reasons,
        })
        output.append(row)
        if name:
            indexes[name].append(("batch", row))
        if source_id:
            source_index[source_id].append(("batch", row))
    return output


def parse_bbox(raw):
    try:
        b = tuple(float(v) for v in raw.split(","))
    except ValueError as e:
        raise argparse.ArgumentTypeError("Expected west,south,east,north") from e
    if len(b) != 4 or not coordinates(*b[:2]) or not coordinates(*b[2:]) or not (b[0] < b[2] and b[1] < b[3]) or (b[2]-b[0])*(b[3]-b[1]) > 4:
        raise argparse.ArgumentTypeError("Invalid bounding box; maximum four square degrees")
    return b


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    path.write_text(json.dumps(data, sort_keys=True, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")


def spreadsheet_value(value):
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def main():
    parser = argparse.ArgumentParser(description="Local, review-only Wich-Wayz location discovery")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--release", required=True)
    parser.add_argument("--bbox", type=parse_bbox, default=PILOT_BBOX)
    parser.add_argument("--inventory", type=Path, help="Optional authorized local public listing CSV")
    parser.add_argument("--evidence", type=Path, help="Optional reviewer-supplied JSON keyed by source ID")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    data = load_json(args.input)
    if not isinstance(data, dict) or data.get("type") != "FeatureCollection" or not isinstance(data.get("features"), list):
        parser.error("Expected Overture GeoJSON FeatureCollection")
    if args.inventory:
        with args.inventory.open(encoding="utf-8-sig", newline="") as file:
            inventory = list(csv.DictReader(file))
    else:
        inventory = []
    evidence = load_json(args.evidence) if args.evidence else {}
    rows = assess(data["features"], args.release, args.bbox, evidence, inventory)
    confidence_order = {"high": 0, "medium": 1, "low": 2}
    status_order = {"manual_review_required": 0, "duplicate_review": 1, "excluded": 2}
    rows.sort(key=lambda r: (status_order[r["review_status"]], confidence_order[r["screening_confidence"]], r["city"].casefold(), r["shop_name"].casefold(), r["source_id"]))
    args.out.mkdir(parents=True, exist_ok=False)
    write_json(args.out / "review.json", rows)
    candidate_rows = [row for row in rows if row["decision"] == "review"]
    write_json(args.out / "candidates.json", candidate_rows)
    for file_name, export_rows in (("review.csv", rows), ("candidates.csv", candidate_rows)):
        with (args.out / file_name).open("w", encoding="utf-8", newline="") as file:
            writer = csv.DictWriter(file, fieldnames=FIELDS)
            writer.writeheader()
            writer.writerows({k: spreadsheet_value(row.get(k)) for k in FIELDS} for row in export_rows)
    report = {
        "input_sha256": hashlib.sha256(args.input.read_bytes()).hexdigest(),
        "release": args.release, "bbox": args.bbox, "total": len(rows), "candidate_count": len(candidate_rows),
        "decision_counts": dict(Counter(r["decision"] for r in rows)),
        "duplicate_counts": dict(Counter(r["duplicate_status"] for r in rows)),
        "review_reason_counts": dict(Counter(reason for r in rows for reason in r["review_reasons"])),
        "sandwich_evidence_counts": dict(Counter(r["sandwich_evidence"] for r in rows)),
        "source_license_counts": dict(Counter(license for r in rows for license in r["source_licenses"])),
        "screening_confidence_counts": dict(Counter(r["screening_confidence"] for r in rows)),
        "review_status_counts": dict(Counter(r["review_status"] for r in rows)),
        "operating_status_counts": dict(Counter(r["operating_status"] or "missing" for r in rows)),
        "review_city_counts": dict(Counter(r["city"] or "missing" for r in rows if r["decision"] == "review")),
        "high_screening_review_count": sum(r["decision"] == "review" and r["screening_confidence"] == "high" for r in rows),
        "inventory_rows": len(inventory), "inventory_provided": bool(args.inventory),
        "eligible_for_publication": 0, "note": "Review artifacts only. No listing was approved or published.",
    }
    write_json(args.out / "report.json", report)
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
