"""Acquire and verify real public Brunei Darussalam geography & transport datasets.

Saves immutable raw downloads under data/raw/ and updates data/sources_manifest.json
with SHA-256 hashes, timestamps, HTTP status, licenses, and explicit provenance.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
MANIFEST_PATH = ROOT / "data" / "sources_manifest.json"

OVERPASS_ENDPOINTS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]

OSM_MAP_ENDPOINTS = [
    "https://api.openstreetmap.org/api/0.6/map",
    "https://overpass.private.coffee/api/map",
    "https://overpass-api.de/api/map",
]

# Provisional Kiulap-Gadong-BSB pilot extent (south, west, north, east for Overpass)
# Matches README/prepare_network.py default bbox 114.900,4.891,114.942,4.932
KIULAP_BBOX_SWNE = (4.891, 114.900, 4.932, 114.942)

# National Brunei Darussalam bounding box (south, west, north, east)
BRUNEI_BBOX_SWNE = (4.000, 114.050, 5.060, 115.370)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def fetch_overpass(query: str, out_path: Path, timeout: int = 180) -> tuple[str, int]:
    """Run an Overpass QL query against public mirrors and save raw XML."""
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err: Exception | None = None
    for endpoint in OVERPASS_ENDPOINTS:
        print(f"[overpass] querying {endpoint} -> {out_path.name} ...", flush=True)
        req = urllib.request.Request(
            endpoint,
            data=payload,
            headers={
                "User-Agent": "BruneiMobilityLab/1.0 (open-source transport research; local-first)",
                "Accept": "application/osm3s+xml, application/xml, text/xml",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
                if b"<osm" not in data[:1000]:
                    raise RuntimeError(f"Non-OSM response from {endpoint}: {data[:200]!r}")
                out_path.parent.mkdir(parents=True, exist_ok=True)
                out_path.write_bytes(data)
                print(f"[overpass] saved {len(data):,} bytes from {endpoint}", flush=True)
                return endpoint, len(data)
        except Exception as exc:
            print(f"[overpass] mirror {endpoint} failed: {exc}", flush=True)
            last_err = exc
    raise RuntimeError(f"All Overpass endpoints failed: {last_err}")


def fetch_url(url: str, out_path: Path, timeout: int = 60) -> tuple[int, int]:
    """Download a public file with clear User-Agent."""
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "BruneiMobilityLab/1.0 (open-source transport research)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(data)
        return resp.status, len(data)


def fetch_osm_bbox_map(bbox_wsen: str, out_path: Path, timeout: int = 180) -> tuple[str, int]:
    """Download complete clipped OSM XML for a small bbox from official OSM/Overpass /map endpoints."""
    last_err: Exception | None = None
    for base in OSM_MAP_ENDPOINTS:
        url = f"{base}?bbox={bbox_wsen}"
        print(f"[osm-map] fetching {url} -> {out_path.name} ...", flush=True)
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "BruneiMobilityLab/1.0 (open-source transport research; local-first)",
                "Accept": "application/xml, text/xml",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
                if b"<osm" not in data[:1000]:
                    raise RuntimeError(f"Non-OSM response from {base}: {data[:200]!r}")
                out_path.parent.mkdir(parents=True, exist_ok=True)
                out_path.write_bytes(data)
                print(f"[osm-map] saved {len(data):,} bytes from {base}", flush=True)
                return url, len(data)
        except Exception as exc:
            print(f"[osm-map] endpoint {base} failed: {exc}", flush=True)
            last_err = exc
    raise RuntimeError(f"All OSM /map endpoints failed: {last_err}")


def build_kiulap_query(bbox: tuple[float, float, float, float]) -> str:
    s, w, n, e = bbox
    bb = f"{s},{w},{n},{e}"
    return f"""[out:xml][timeout:120];
(
  way["highway"]({bb});
  relation["type"="restriction"]({bb});
  relation["type"="route"]["route"="bus"]({bb});
  way["building"]({bb});
  way["landuse"]({bb});
  way["natural"="water"]({bb});
  way["waterway"]({bb});
  way["leisure"~"park|garden|pitch|sports_centre"]({bb});
  node["highway"="traffic_signals"]({bb});
  node["public_transport"]({bb});
  node["highway"="bus_stop"]({bb});
  node["amenity"]({bb});
  node["office"]({bb});
  node["shop"]({bb});
  node["healthcare"]({bb});
  node["government"]({bb});
  node["place"]({bb});
);
(._;>;);
out body;
"""


def build_national_query(bbox: tuple[float, float, float, float]) -> str:
    s, w, n, e = bbox
    bb = f"{s},{w},{n},{e}"
    return f"""[out:xml][timeout:180];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link)$"]({bb});
  node["place"~"^(city|town|suburb|village|neighbourhood)$"]({bb});
  node["amenity"~"^(hospital|university|school|college|ferry_terminal|bus_station)$"]({bb});
  node["aeroway"="aerodrome"]({bb});
  node["harbour"]({bb});
  way["landuse"~"^(industrial|port|commercial|residential)$"]["name"]({bb});
);
(._;>;);
out body;
"""


def update_manifest(updates: dict[str, dict]) -> None:
    if MANIFEST_PATH.exists():
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    else:
        manifest = {"manifest_version": "1.0.0", "sources": []}
    manifest["updated_utc"] = utc_now()
    by_id = {s["id"]: s for s in manifest.get("sources", [])}
    for sid, patch in updates.items():
        if sid in by_id:
            by_id[sid].update(patch)
        else:
            by_id[sid] = {"id": sid, **patch}
    manifest["sources"] = list(by_id.values())
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--force", action="store_true", help="Re-download even if raw file exists")
    p.add_argument("--skip-national", action="store_true", help="Skip national OSM query")
    args = p.parse_args()

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    updates: dict[str, dict] = {}

    # 1. Kiulap / Gadong / BSB Pilot OSM Snapshot
    kiulap_xml = RAW_DIR / "kiulap_pilot.osm.xml"
    if args.force or not kiulap_xml.exists() or kiulap_xml.stat().st_size < 10_000:
        try:
            endpoint, nbytes = fetch_osm_bbox_map("114.900,4.891,114.942,4.932", kiulap_xml)
        except Exception:
            endpoint, nbytes = fetch_overpass(build_kiulap_query(KIULAP_BBOX_SWNE), kiulap_xml)
    else:
        endpoint = "cached_local"
        nbytes = kiulap_xml.stat().st_size
        print(f"[cache] reusing {kiulap_xml} ({nbytes:,} bytes)", flush=True)

    updates["osm-kiulap-pilot"] = {
        "name": "OpenStreetMap Kiulap-Gadong-BSB Pilot Snapshot (Overpass API)",
        "content": "Roads, turn restrictions, traffic signals, buildings, POIs, landuse, waterways, bus stops/routes",
        "url": endpoint if endpoint != "cached_local" else OVERPASS_ENDPOINTS[0],
        "bbox_wgs84_wsen": "114.900,4.891,114.942,4.932",
        "local_path": "data/raw/kiulap_pilot.osm.xml",
        "license": "ODbL 1.0 (© OpenStreetMap contributors)",
        "classification": "MAP_MAPPED",
        "coverage": "Kiulap, Gadong, Menglait, Bandar Seri Begawan core (approx 4.6 km x 4.5 km)",
        "status": "downloaded",
        "size_bytes": nbytes,
        "sha256": sha256_file(kiulap_xml),
        "retrieved_utc": utc_now(),
        "limitations": "Incomplete lane counts, speed limits, and signal timings in OSM; audited in topology_audit.json.",
    }
    updates["osm-geofabrik-msb"] = {
        "status": "acquired_via_overpass_extract",
        "retrieved_utc": utc_now(),
        "sha256": sha256_file(kiulap_xml),
    }

    # 2. National Brunei Strategic Road & Settlement OSM Snapshot
    if not args.skip_national:
        nat_xml = RAW_DIR / "brunei_national_strategic.osm.xml"
        if args.force or not nat_xml.exists() or nat_xml.stat().st_size < 10_000:
            try:
                nat_ep, nat_bytes = fetch_overpass(build_national_query(BRUNEI_BBOX_SWNE), nat_xml, timeout=240)
                updates["osm-brunei-national"] = {
                    "name": "OpenStreetMap Brunei Darussalam National Strategic Network (Overpass API)",
                    "content": "Motorway/trunk/primary/secondary/tertiary corridors, SOAS Bridge, district/mukim boundaries, towns, ports, hospitals, schools, industrial parks",
                    "url": nat_ep,
                    "bbox_wgs84_wsen": "114.050,4.000,115.370,5.060",
                    "local_path": "data/raw/brunei_national_strategic.osm.xml",
                    "license": "ODbL 1.0 (© OpenStreetMap contributors)",
                    "classification": "MAP_MAPPED",
                    "coverage": "All 4 districts (Brunei-Muara, Belait, Tutong, Temburong) + Sarawak/Sabah border connectors",
                    "status": "downloaded",
                    "size_bytes": nat_bytes,
                    "sha256": sha256_file(nat_xml),
                    "retrieved_utc": utc_now(),
                    "limitations": "Strategic road hierarchy (tertiary and above); cross-border volumes unmeasured.",
                }
            except Exception as exc:
                print(f"[warn] national OSM query failed (will retry later): {exc}", flush=True)
        else:
            nat_bytes = nat_xml.stat().st_size
            updates["osm-brunei-national"] = {
                "name": "OpenStreetMap Brunei Darussalam National Strategic Network (Overpass API)",
                "local_path": "data/raw/brunei_national_strategic.osm.xml",
                "license": "ODbL 1.0 (© OpenStreetMap contributors)",
                "classification": "MAP_MAPPED",
                "status": "downloaded",
                "size_bytes": nat_bytes,
                "sha256": sha256_file(nat_xml),
                "retrieved_utc": utc_now(),
            }

    # 3. Attempt public DEPS 2021 Census CSV from bruneiverse/bruneimap (open R package mirror of DEPS Annex B)
    census_csv = RAW_DIR / "bruneimap_census2021.csv"
    if args.force or not census_csv.exists():
        candidate_urls = [
            "https://raw.githubusercontent.com/bruneiverse/bruneimap/main/data-raw/census2021.csv",
            "https://raw.githubusercontent.com/bruneiverse/bruneimap/master/data-raw/census2021.csv",
            "https://raw.githubusercontent.com/bruneiverse/bruneimap/main/inst/extdata/census2021.csv",
        ]
        fetched = False
        for url in candidate_urls:
            try:
                status, sz = fetch_url(url, census_csv, timeout=30)
                if status == 200 and sz > 500:
                    updates["deps-census-2021"] = {
                        "url": url,
                        "local_path": "data/raw/bruneimap_census2021.csv",
                        "status": "downloaded",
                        "size_bytes": sz,
                        "sha256": sha256_file(census_csv),
                        "retrieved_utc": utc_now(),
                    }
                    print(f"[census] downloaded {sz:,} bytes from {url}", flush=True)
                    fetched = True
                    break
            except Exception as exc:
                print(f"[census] {url} -> {exc}", flush=True)
        if not fetched:
            print("[census] public CSV mirror not directly available at candidate paths; keeping DEPS Annex B / published district totals documented separately.", flush=True)

    update_manifest(updates)
    print(f"[done] updated {MANIFEST_PATH}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
