import argparse
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from discover import PILOT_BBOX, assess, parse_bbox, spreadsheet_value
from download import feature_collection, source_uri


def feature(fid, name, category="sandwich_shop", longitude=-78.70, latitude=35.80,
            street="123 Example Road", brand=None, status="open", confidence=0.9,
            postcode="27601", country="US"):
    return {
        "type": "Feature", "id": fid,
        "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
        "properties": {
            "names": {"primary": name}, "taxonomy": {"primary": category, "hierarchy": ["food_and_drink", category]},
            "addresses": [{"freeform": street, "locality": "Synthetic City", "region": "US-NC", "postcode": postcode, "country": country}],
            "brand": {"names": {"primary": brand}} if brand else None,
            "websites": ["https://example.test/menu"], "confidence": confidence,
            "operating_status": status, "sources": [{"dataset": "synthetic_source", "license": "CDLA-Permissive-2.0"}],
        },
    }


def evaluate(features, **kwargs):
    return {row["source_id"]: row for row in assess(features, "synthetic-test", PILOT_BBOX, **kwargs)}


class DiscoveryTests(unittest.TestCase):
    def test_specialist_without_ownership_evidence_is_review_only(self):
        row = evaluate([feature("1", "Example Sandwich Co")])["1"]
        self.assertEqual(row["decision"], "review")
        self.assertEqual(row["state"], "NC")
        self.assertEqual(row["sandwich_evidence"], "specialist_category")
        self.assertEqual(row["source_datasets"], ["synthetic_source"])
        self.assertEqual(row["source_licenses"], ["CDLA-Permissive-2.0"])
        self.assertEqual(row["source_provenance"], [{"dataset": "synthetic_source", "license": "CDLA-Permissive-2.0"}])
        self.assertEqual(row["screening_confidence"], "medium")
        self.assertEqual(row["review_status"], "manual_review_required")
        self.assertEqual(row["chain_attestation"], "unsure")
        self.assertEqual(row["estimated_location_count"], "unsure")
        self.assertFalse(row["eligibility_confirmed"])
        self.assertIn("verify_independence_and_total_brand_locations", row["review_reasons"])

    def test_mixed_menu_requires_evidence(self):
        items = [feature("1", "Example BBQ", "barbecue_restaurant"), feature("2", "Example Cafe", "cafe")]
        rows = evaluate(items, evidence={"1": {"menu_url": "https://example.test/menu", "sandwich_note": "Synthetic sandwich offering"}})
        self.assertEqual(rows["1"]["sandwich_evidence"], "reviewer_menu_note")
        self.assertEqual(rows["1"]["decision"], "review")
        self.assertFalse(rows["1"]["eligibility_confirmed"])
        self.assertEqual(rows["2"]["decision"], "excluded")

    def test_name_signal_is_not_menu_verification(self):
        row = evaluate([feature("1", "Example Sandwich Cafe", "cafe")])["1"]
        self.assertIn("confirm_sandwich_menu", row["review_reasons"])

    def test_known_prohibited_chain_and_franchise(self):
        rows = evaluate([feature("1", "Subway #99"), feature("2", "Generic Sandwich", brand="Jersey Mike's"),
                         feature("3", "Example Subs")], evidence={"3": {"chain_attestation": "yes"}})
        for row in rows.values():
            self.assertEqual(row["decision"], "excluded")
            self.assertFalse(row["eligibility_confirmed"])

    def test_additional_confirmed_chain_names_are_excluded(self):
        rows = evaluate([feature("1", "Honey Baked Ham"), feature("2", "Jason’s Deli"), feature("3", "Which Wich Holly Springs"), feature("4", "Charleys Philly Steaks")])
        self.assertTrue(all(row["decision"] == "excluded" for row in rows.values()))
        self.assertTrue(all("chain_franchise_or_10_plus_brand" in row["review_reasons"] for row in rows.values()))

    def test_ten_distinct_addresses_exclude_brand(self):
        rows = evaluate([feature(str(i), "Example Subs", street=f"{i} Example Road") for i in range(10)])
        self.assertTrue(all(r["decision"] == "excluded" and r["estimated_location_count"] == "gte10" for r in rows.values()))

    def test_regional_sample_never_proves_small_brand(self):
        rows = evaluate([feature("1", "Example Subs"), feature("2", "Example Subs", street="234 Example Road", longitude=-78.72)])
        self.assertEqual(rows["2"]["duplicate_status"], "inventory_not_checked")
        self.assertEqual(rows["2"]["estimated_location_count"], "unsure")

    def test_invalid_coordinates_and_closed_businesses_are_excluded(self):
        rows = evaluate([feature("1", "Bad Point", longitude=181), feature("2", "Outside Point", longitude=-80),
                         feature("3", "Closed Deli", status="permanently_closed")])
        self.assertTrue(all(r["decision"] == "excluded" for r in rows.values()))

    def test_incomplete_address_and_low_confidence(self):
        row = evaluate([feature("1", "Example Deli", postcode="", confidence=0.1)])["1"]
        self.assertIn("incomplete_or_invalid_address_identity", row["review_reasons"])
        self.assertIn("check_source_confidence", row["review_reasons"])

    def test_exact_and_near_duplicates_and_distinct_branch(self):
        inventory = [{"source_id": "old", "shop_name": "Example Deli", "address": "123 Example Rd",
                      "city": "Synthetic City", "state": "NC", "zip": "27601",
                      "longitude": "-78.70", "latitude": "35.80"}]
        rows = evaluate([feature("1", "Example Deli"), feature("2", "Example Deli", street="125 Example Road"),
                         feature("3", "Example Deli", street="600 Other Road", longitude=-78.74)], inventory=inventory)
        self.assertEqual(rows["1"]["duplicate_status"], "exact_duplicate")
        self.assertEqual(rows["2"]["duplicate_status"], "probable_duplicate")
        self.assertEqual(rows["3"]["duplicate_status"], "new")

    def test_same_source_id_detected_even_if_name_changes(self):
        inventory = [{"source_id": "1", "shop_name": "Prior Name"}]
        self.assertEqual(evaluate([feature("1", "New Deli")], inventory=inventory)["1"]["duplicate_status"], "exact_duplicate")

    def test_deterministic_sort_and_batch_duplicate(self):
        items = [feature("2", "Example Deli"), feature("1", "Example Deli")]
        self.assertEqual(assess(items, "synthetic-test", PILOT_BBOX), assess(list(reversed(items)), "synthetic-test", PILOT_BBOX))
        self.assertEqual(evaluate(items)["2"]["duplicate_status"], "exact_duplicate")

    def test_bounds_limit_and_csv_formula_safety(self):
        with self.assertRaises(argparse.ArgumentTypeError):
            parse_bbox("invalid")
        self.assertEqual(spreadsheet_value("=1+1"), "'=1+1")
        self.assertEqual(spreadsheet_value(-78.7), -78.7)

    def test_download_contract_and_release_validation(self):
        self.assertIn("/2026-12-16.0/theme=places/type=place/", source_uri("2026-12-16.0"))
        with self.assertRaises(ValueError):
            source_uri("latest; DROP TABLE places")
        with self.assertRaises(ValueError):
            feature_collection([{}] * 50001)
        result = feature_collection([{"id": "x", "longitude": -78.7, "latitude": 35.8, "names": {"primary": "Example Deli"}}])
        self.assertEqual(result["features"][0]["geometry"]["coordinates"], [-78.7, 35.8])

    def test_cli_artifacts_are_deterministic_and_read_only(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            inp = root / "synthetic.geojson"
            inp.write_text(json.dumps({"type": "FeatureCollection", "features": [feature("1", "Example Deli")]}))
            script = Path(__file__).with_name("discover.py")
            for name in ("first", "second"):
                subprocess.run([sys.executable, str(script), "--input", str(inp), "--release", "synthetic-test",
                                "--out", str(root / name)], check=True, capture_output=True)
            for name in ("review.json", "review.csv", "candidates.json", "candidates.csv", "report.json"):
                self.assertEqual((root / "first" / name).read_bytes(), (root / "second" / name).read_bytes())
            report = json.loads((root / "first" / "report.json").read_text())
            self.assertEqual(report["eligible_for_publication"], 0)
            self.assertIn("source_license_counts", report)
            exported = json.loads((root / "first" / "review.json").read_text())
            self.assertEqual(exported[0]["source_licenses"], ["CDLA-Permissive-2.0"])
            self.assertEqual(exported[0]["source_provenance"], [{"dataset": "synthetic_source", "license": "CDLA-Permissive-2.0"}])
            self.assertEqual(report["candidate_count"], 1)
            candidate_rows = json.loads((root / "first" / "candidates.json").read_text())
            self.assertEqual([row["shop_name"] for row in candidate_rows], ["Example Deli"])
            self.assertFalse(report["inventory_provided"])


if __name__ == "__main__":
    unittest.main()
