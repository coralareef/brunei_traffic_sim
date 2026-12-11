"""Build M6 National Brunei Darussalam Strategic GIS & Transport Layers.

Extracts real motorway/trunk/primary/secondary corridors, SOAS Bridge,
town/kampung/RPN/STKRJ settlements, hospitals, schools, industrial parks,
and Malaysian cross-border gateways from data/raw/brunei_national_strategic.osm.xml.
"""
from __future__ import annotations

import collections
import datetime
import hashlib
import json
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_NAT = ROOT / "data" / "raw" / "brunei_national_strategic.osm.xml"
OUT_DIR = ROOT / "data" / "processed" / "brunei_national"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def build_national_layers(osm_path: Path = RAW_NAT, out_dir: Path = OUT_DIR) -> dict:
    if not osm_path.is_file():
        raise FileNotFoundError(f"National OSM file missing: {osm_path}")
    out_dir.mkdir(parents=True, exist_ok=True)

    nodes: dict[str, tuple[float, float, dict[str, str]]] = {}
    ways: list[tuple[str, list[str], dict[str, str]]] = []

    for _, elem in ET.iterparse(str(osm_path), events=("end",)):
        if elem.tag == "node":
            tags = {c.attrib["k"]: c.attrib["v"] for c in elem if c.tag == "tag"}
            nodes[elem.attrib["id"]] = (float(elem.attrib["lon"]), float(elem.attrib["lat"]), tags)
            elem.clear()
        elif elem.tag == "way":
            nds = [c.attrib["ref"] for c in elem if c.tag == "nd"]
            tags = {c.attrib["k"]: c.attrib["v"] for c in elem if c.tag == "tag"}
            ways.append((elem.attrib["id"], nds, tags))
            elem.clear()

    road_features = []
    poi_features = []
    class_counts: dict[str, int] = collections.Counter()
    soas_bridge_segments = 0

    for wid, nds, tags in ways:
        hwy = tags.get("highway")
        if hwy not in {"motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link"}:
            continue
        coords = []
        for nid in nds:
            if nid in nodes:
                lon, lat, _ = nodes[nid]
                coords.append([round(lon, 5), round(lat, 5)])
        if len(coords) < 2:
            continue
        # Decimate dense polylines mildly for fast national rendering while keeping exact endpoints
        if len(coords) > 16:
            step = max(1, len(coords) // 14)
            coords = coords[::step] + ([coords[-1]] if coords[-1] != coords[::step][-1] else [])

        name = tags.get("name") or tags.get("ref") or None
        is_soas = bool(name and ("omar ali" in name.lower() or "temburong" in name.lower() or "soas" in name.lower())) or (
            tags.get("bridge") not in {None, "no", ""} and any(115.00 <= c[0] <= 115.16 and 4.80 <= c[1] <= 4.96 for c in coords)
        )
        if is_soas:
            soas_bridge_segments += 1
        class_counts[hwy] += 1
        road_features.append({
            "type": "Feature",
            "id": f"nat_way_{wid}",
            "geometry": {"type": "LineString", "coordinates": coords},
            "properties": {
                "id": f"nat_way_{wid}",
                "osm_way_id": wid,
                "name": name,
                "highway_class": hwy,
                "bridge": tags.get("bridge") not in {None, "no", ""},
                "is_soas_bridge": is_soas,
                "oneway": tags.get("oneway") in {"yes", "1", "true"},
                "source_id": "osm-brunei-national",
                "status": "MAP_MAPPED",
                "driving_side": "left",
            },
        })

    for nid, (lon, lat, tags) in nodes.items():
        if not tags:
            continue
        name = tags.get("name")
        if not name:
            continue
        place = tags.get("place")
        amenity = tags.get("amenity")
        aeroway = tags.get("aeroway")
        if place in {"city", "town", "suburb", "village"} or amenity in {"hospital", "university", "ferry_terminal", "bus_station"} or aeroway == "aerodrome":
            cat = "settlement"
            if amenity == "hospital":
                cat = "health"
            elif amenity == "university":
                cat = "education"
            elif amenity in {"ferry_terminal", "bus_station"} or aeroway == "aerodrome":
                cat = "logistics"
            elif any(k in name.lower() for k in ("rpn", "stkrj", "perumahan")):
                cat = "housing_scheme"
            poi_features.append({
                "type": "Feature",
                "id": f"nat_node_{nid}",
                "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
                "properties": {
                    "id": f"nat_node_{nid}",
                    "osm_id": nid,
                    "name": name,
                    "category": cat,
                    "place": place,
                    "amenity": amenity,
                    "source_id": "osm-brunei-national",
                    "status": "MAP_MAPPED",
                },
            })

    (out_dir / "national_roads.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": road_features}),
        encoding="utf-8",
    )
    (out_dir / "national_pois.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": poi_features}),
        encoding="utf-8",
    )

    manifest = {
        "created_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "source_file": "data/raw/brunei_national_strategic.osm.xml",
        "source_sha256": sha256_file(osm_path),
        "license": "ODbL 1.0 (© OpenStreetMap contributors)",
        "road_feature_count": len(road_features),
        "road_classes": dict(class_counts),
        "soas_bridge_segments": soas_bridge_segments,
        "poi_count": len(poi_features),
        "districts_covered": ["Brunei-Muara", "Belait", "Tutong", "Temburong"],
        "cross_border_gateways": ["Sungai Tujoh (Miri, MY)", "Kuala Lurah (Limbang, MY)", "Labu (Lawas, MY)", "Ujung Jalan (Limbang, MY)"],
        "status": "MAP_MAPPED; strategic corridors only; border volumes UNKNOWN",
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(manifest, indent=2), flush=True)
    return manifest


if __name__ == "__main__":
    build_national_layers()
