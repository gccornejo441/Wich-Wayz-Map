# Wich-Wayz location discovery — #176

This proof of concept creates local review files. It cannot authenticate to Wich-Wayz, connect to Turso, make Mapbox requests, submit a shop, change ratings, or publish a listing. All records have `eligibility_confirmed: false`. Keep the existing payment and staging work separate.

## Eligibility

Wich-Wayz discovers independent sandwich destinations, not every restaurant selling food. Dedicated sandwich shops, delis and other independent specialists are strong candidates. BBQ shops, cafés, bakeries and mixed-menu venues need evidence of a relevant sandwich offering. The existing application excludes chains, franchises, blocked brands and brands with ten or more locations. The proof of concept conservatively screens known chains and regional observed brand counts; neither the absence of a brand field nor fewer than ten local records proves eligibility. Every non-excluded record requires review. The known-chain list is a preliminary screening aid, not a replacement for the existing server-side policy in `server/api/lib/chainScore.js`.

No existing inventory is fetched automatically. A separately authorized public-listing-only CSV may be supplied for duplicate detection. Records with identical source IDs or normalized names/addresses are flagged as exact duplicates; same-name points within 100 metres are flagged for review. Distinct locations are never merged. No evidence of ownership, total brand size, category, menu, operating status or source quality is invented.

## Source and licensing

The primary source is Overture Maps Places. The [Places guide](https://docs.overturemaps.org/guides/places/), [place schema](https://docs.overturemaps.org/schema/reference/places/place/), [taxonomy](https://docs.overturemaps.org/guides/places/taxonomy/) and [DuckDB guide](https://docs.overturemaps.org/getting-data/duckdb/) document the relevant fields and download approach. The Places theme identifies source datasets and licenses; review the [attribution and licensing guidance](https://docs.overturemaps.org/attribution/) and applicable release notices before redistributing records. Source identifiers, release ID, source dataset names, categories, coordinates and confidence are retained in review artifacts. Confidence describes record existence/quality, not sandwich quality or ownership. A regional export is not a complete brand inventory.

OpenStreetMap and authorized first-party business/menu information may be investigated as secondary sources; review licenses and permitted reuse separately. Do not copy copyrighted menu text, reviews, images, or temporary Mapbox geocoding results into the database. Provider-specific retention is coordinated with #165. No paid API, additional cloud account, or new running service is needed for the local workflow. Never use a paid cloud DuckDB instance for this pilot.

## Local workflow

Python 3.10+ is required for processing. Standard-library-only tests do not require network access. Run from this directory:

```sh
python -m unittest -v
```

Optional source retrieval requires DuckDB installed into a local virtual environment and public internet access. The query is based on the official December 2026 release example; the current taxonomy uses `taxonomy` and `basic_category`, not the retired `categories` property. The downloader restricts access to the public Overture dataset, the selected release, geographic bounds, and food/category/name signals. It does not accept arbitrary URLs. The maximum area is four square degrees and result count is capped at 50,000; split larger regions. Install the optional package on a local machine only:

```sh
python -m venv .venv
python -m pip install duckdb
python download.py --release 2026-12-16.0 --bbox=-79.15,35.55,-78.40,36.15 --out /tmp/ww-pilot.geojson
python discover.py --input /tmp/ww-pilot.geojson --release 2026-12-16.0 --out /tmp/ww-review
```

Activate the virtual environment before installation (on Windows/WSL use the appropriate activation or the environment's Python). Choose an accessible output directory outside the repository, and a new output directory for each invocation. The bounds are a proposed Raleigh–Durham/Triangle pilot rectangle, not a precise administrative boundary. Verify release and provider terms before use. If fetching via the official Overture CLI instead, export a GeoJSON FeatureCollection with the same fields, verify its actual release, and pass the release to the processor. Do not label a latest-release export with an unverified release date.

If authorized, supply `--inventory /path/to/public-listing-export.csv` with columns `source_id,location_id,shop_name,address,city,state,zip,latitude,longitude`. Only public business fields are permitted; do not export user IDs, emails, votes, credentials or membership information. Missing source IDs are allowed for legacy listings. Without inventory, the report explicitly marks inventory checks unavailable. Optional `--evidence /path/to/reviewer-evidence.json` accepts an object keyed by Overture source ID with reviewer-provided `menu_url`, short factual `sandwich_note`, and optional `chain_attestation`, `estimated_location_count`, and `brand_status`. These notes are hints for review and do not grant eligibility. They are not independently verified by the script.

Outputs:

- `review.json`: canonical review-only records and provenance.
- `review.csv`: spreadsheet-friendly review-only records, with formula-prefix protection. Deliberately not the exact admin import template.
- `report.json`: source checksum, release, bounds, decision/duplicate/reason counts. No eligible-to-publish records.

Do not upload the review CSV directly into the application's Admin Bulk Shop Upload. After a separate implementation approval, map confirmed rows to the existing CSV headers (`shop_name,shop_description,address,address_second,city,state,zip,country,latitude,longitude,phone,website_url,categories,chain_attestation,estimated_location_count,eligibility_confirmed`), choose valid app categories and write truthful descriptions, validate all eligibility attestations and source licenses, reject unresolved duplicates, and require verified coordinates so the upload cannot fall back to billable or non-retainable geocoding. Keep source IDs/license/evidence in a separate provenance record associated with approved listings. Test in an isolated staging database, with controlled batch size, audit records and rollback. Reuse the existing `BulkUploadCard`, CSV parser and authenticated submission logic rather than bypassing them.

## Capacity planning

A local in-memory SQLite experiment using the tracked staging schema with synthetic records (one independent shop, location, shop-location association and category association per listing, shared synthetic user/category) produced the following rough estimates. JSON approximated the unpaginated shops API response with one category per shop, 165-character synthetic description and a single location. Actual per-record size, traffic, provider billing and browser rendering were not measured.

| Listings | SQLite pages (decimal MB) | Uncompressed JSON (decimal MB) | Listing row inserts | Approximate rows in a full shops query (1 category) |
| --- | ---: | ---: | ---: | ---: |
| 1,000 | 0.78 | 0.73 | 4,000 | 1,000 |
| 5,000 | 2.97 | 3.67 | 20,000 | 5,000 |
| 10,000 | 5.70 | 7.35 | 40,000 | 10,000 |

These are illustrative total storage and logical operations, not a Turso quota guarantee (indexes, scans, multiple categories and sync/storage overhead matter). Current `GET /api/shops` loads the active catalog and associated categories, and `shopContext` caches it in IndexedDB. At 5k–10k listings, measure cold-load latency, API bytes/reads, map rendering responsiveness and client search cost with synthetic data under #155 before approving expansion; only introduce viewport queries, pagination or clustering based on evidence. Do not enable a recurring ingestion job before that assessment.

## Validation status

Local Python 3.12 tests exercise synthetic specialist and mixed-menu cases, prohibited chains and brand counts, uncertain eligibility, invalid coordinates, closed businesses, duplicate handling, deterministic files, spreadsheet-safe values and the download result/release contract. No real credentials or business data used. Direct GitHub clone failed TLS certificate verification in the execution workspace; repository files were inspected through the GitHub connector at main commit `153a6cf7fd4f356fdcd1699748e20a39f9942a4c`. Public Overture endpoint returned HTTP 403 and DuckDB is not installed locally, so the real download query, actual pilot yield, taxonomy label coverage, live inventory duplicate assessment, attribution display, and browser performance remain unvalidated. No app source, dependency, configuration, hosted database, or payment changes were made. This must remain draft until the actual source pilot can be completed.
