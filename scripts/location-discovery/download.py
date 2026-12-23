import argparse
import json
import re
from pathlib import Path

from discover import PILOT_BBOX, parse_bbox

MAX_FEATURES = 50000
QUERY = """
SELECT id, names, taxonomy, basic_category, addresses, brand, sources,
       confidence, operating_status, websites,
       ST_X(geometry) AS longitude, ST_Y(geometry) AS latitude
FROM read_parquet(?, filename=true, hive_partitioning=1)
WHERE bbox.xmin BETWEEN ? AND ?
  AND bbox.ymin BETWEEN ? AND ?
  AND (list_contains(taxonomy.hierarchy, 'food_and_drink')
       OR regexp_matches(lower(coalesce(names.primary, '')), 'sandwich|deli|cheesesteak|hoagie|banh mi|panini')
       OR regexp_matches(lower(coalesce(taxonomy.primary, '')), 'sandwich|deli|cheesesteak|bakery|caf[eé]|restaurant|grocery|food_truck'))
LIMIT 50001
"""


def source_uri(release):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", release):
        raise ValueError("Use an exact published Overture release identifier")
    return f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*"


def feature_collection(records):
    if len(records) > MAX_FEATURES:
        raise ValueError("Result exceeds 50,000 features; select a smaller bounding box")
    features = []
    for record in records:
        record = dict(record)
        longitude, latitude = record.pop("longitude"), record.pop("latitude")
        features.append({
            "type": "Feature",
            "id": record["id"],
            "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
            "properties": record,
        })
    features.sort(key=lambda f: (str(f["id"]), json.dumps(f, default=str, sort_keys=True)))
    return {"type": "FeatureCollection", "features": features}


def main():
    parser = argparse.ArgumentParser(description="Download open Overture Places data only for a bounded area")
    parser.add_argument("--release", required=True)
    parser.add_argument("--bbox", type=parse_bbox, default=PILOT_BBOX)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    url = source_uri(args.release)
    if args.out.exists():
        parser.error("Output already exists; choose a new file")
    try:
        import duckdb
    except ImportError:
        parser.error("Install duckdb in a local virtual environment first")
    west, south, east, north = args.bbox
    with duckdb.connect(":memory:") as conn:
        conn.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
        cursor = conn.execute(QUERY, [url, west, east, south, north])
        columns = [c[0] for c in cursor.description]
        records = [dict(zip(columns, row)) for row in cursor.fetchall()]
    result = feature_collection(records)
    with args.out.open("x", encoding="utf-8") as file:
        json.dump(result, file, sort_keys=True, ensure_ascii=False, default=str, allow_nan=False)
        file.write("\n")
    print(f"Downloaded {len(records)} candidate-source records from release {args.release} into a local file; nothing published.")


if __name__ == "__main__":
    main()
