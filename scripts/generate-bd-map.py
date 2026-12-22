#!/usr/bin/env python3
"""
Download geoBoundaries BGD ADM2 simplified GeoJSON and generate
src/data/bdMapPaths.ts with crisp projected SVG paths for all 64 districts.
"""
import json
import math
import os
import urllib.request

GEOJSON_URL = (
    "https://www.geoboundaries.org/data/snapshots/"
    "1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/"
    "gbOpen/BGD/ADM2/geoBoundaries-BGD-ADM2_simplified.geojson"
)

VIEW_W = 500.0
VIEW_H = 660.0
PAD = 14.0
COS_LAT = math.cos(math.radians(23.7))
SIMPLIFY_TOL = 0.72
MIN_POLY_AREA = 1.2

# Normalize GeoJSON shapeName to canonical Dabaru district IDs
NAME_TO_ID = {
    "bagerhat": "bagerhat",
    "bandarban": "bandarban",
    "barguna": "barguna",
    "barisal": "barishal",
    "barishal": "barishal",
    "bhola": "bhola",
    "bogra": "bogura",
    "bogura": "bogura",
    "brahamanbaria": "brahmanbaria",
    "brahmanbaria": "brahmanbaria",
    "chandpur": "chandpur",
    "chapai nawabganj": "chapai-nawabganj",
    "chittagong": "chattogram",
    "chattogram": "chattogram",
    "chuadanga": "chuadanga",
    "comilla": "cumilla",
    "cumilla": "cumilla",
    "cox's bazar": "coxs-bazar",
    "coxs bazar": "coxs-bazar",
    "dhaka": "dhaka",
    "dinajpur": "dinajpur",
    "faridpur": "faridpur",
    "feni": "feni",
    "gaibandha": "gaibandha",
    "gazipur": "gazipur",
    "gopalganj": "gopalganj",
    "habiganj": "habiganj",
    "jamalpur": "jamalpur",
    "jessore": "jashore",
    "jashore": "jashore",
    "jhalokati": "jhalokati",
    "jhenaidah": "jhenaidah",
    "joypurhat": "joypurhat",
    "khagrachhari": "khagrachhari",
    "khulna": "khulna",
    "kishoreganj": "kishoreganj",
    "kurigram": "kurigram",
    "kushtia": "kushtia",
    "lakshmipur": "lakshmipur",
    "lalmonirhat": "lalmonirhat",
    "madaripur": "madaripur",
    "magura": "magura",
    "manikganj": "manikganj",
    "maulvibazar": "moulvibazar",
    "moulvibazar": "moulvibazar",
    "meherpur": "meherpur",
    "munshiganj": "munshiganj",
    "mymensingh": "mymensingh",
    "naogaon": "naogaon",
    "narail": "narail",
    "narayanganj": "narayanganj",
    "narsingdi": "narsingdi",
    "natore": "natore",
    "nawabganj": "chapai-nawabganj",
    "netrakona": "netrokona",
    "netrokona": "netrokona",
    "nilphamari": "nilphamari",
    "noakhali": "noakhali",
    "pabna": "pabna",
    "panchagarh": "panchagarh",
    "patuakhali": "patuakhali",
    "pirojpur": "pirojpur",
    "rajbari": "rajbari",
    "rajshahi": "rajshahi",
    "rangamati": "rangamati",
    "rangpur": "rangpur",
    "satkhira": "satkhira",
    "shariatpur": "shariatpur",
    "sherpur": "sherpur",
    "sirajganj": "sirajganj",
    "sunamganj": "sunamganj",
    "sylhet": "sylhet",
    "tangail": "tangail",
    "thakurgaon": "thakurgaon",
}


def perp_dist(p, a, b):
    x, y = p
    x1, y1 = a
    x2, y2 = b
    dx, dy = x2 - x1, y2 - y1
    if dx == 0 and dy == 0:
        return math.hypot(x - x1, y - y1)
    t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))


def douglas_peucker(pts, tol):
    if len(pts) <= 3:
        return pts
    stack = [(0, len(pts) - 1)]
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    while stack:
        s, e = stack.pop()
        max_d = -1.0
        idx = s
        a, b = pts[s], pts[e]
        for i in range(s + 1, e):
            d = perp_dist(pts[i], a, b)
            if d > max_d:
                max_d = d
                idx = i
        if max_d > tol:
            keep[idx] = True
            stack.append((s, idx))
            stack.append((idx, e))
    return [pts[i] for i in range(len(pts)) if keep[i]]


def ring_area_and_centroid(ring):
    if len(ring) < 3:
        return 0.0, (0.0, 0.0)
    a2 = 0.0
    cx = 0.0
    cy = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % len(ring)]
        cross = x1 * y2 - x2 * y1
        a2 += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    if abs(a2) < 1e-6:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return 0.0, ((min(xs) + max(xs)) / 2.0, (min(ys) + max(ys)) / 2.0)
    area = abs(a2) * 0.5
    return area, (cx / (3.0 * a2), cy / (3.0 * a2))


def iter_rings(geometry):
    gtype = geometry["type"]
    coords = geometry["coordinates"]
    if gtype == "Polygon":
        yield coords[0]
    elif gtype == "MultiPolygon":
        for poly in coords:
            yield poly[0]


def main():
    import sys
    if len(sys.argv) > 1 and os.path.exists(sys.argv[1]):
        print(f"Reading local GeoJSON: {sys.argv[1]} ...")
        with open(sys.argv[1], "r", encoding="utf-8") as fp:
            data = json.load(fp)
    else:
        print(f"Downloading {GEOJSON_URL} ...")
        req = urllib.request.Request(GEOJSON_URL, headers={"User-Agent": "DabaruMapGen/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))

    features = data["features"]
    assert len(features) == 64, f"Expected 64 features, got {len(features)}"

    # Collect raw projected bounds
    min_x = min_y = float("inf")
    max_x = max_y = float("-inf")
    raw_items = []
    for f in features:
        name = f["properties"].get("shapeName", "").strip()
        key = name.lower()
        if key not in NAME_TO_ID:
            raise ValueError(f"Unmapped GeoJSON district name: {name!r}")
        did = NAME_TO_ID[key]
        rings = list(iter_rings(f["geometry"]))
        proj_rings = []
        for r in rings:
            pr = [(lon * COS_LAT, -lat) for lon, lat in r]
            for x, y in pr:
                if x < min_x: min_x = x
                if x > max_x: max_x = x
                if y < min_y: min_y = y
                if y > max_y: max_y = y
            proj_rings.append(pr)
        raw_items.append((did, name, proj_rings))

    span_x = max_x - min_x
    span_y = max_y - min_y
    scale = min((VIEW_W - 2 * PAD) / span_x, (VIEW_H - 2 * PAD) / span_y)
    off_x = (VIEW_W - span_x * scale) / 2.0 - min_x * scale
    off_y = (VIEW_H - span_y * scale) / 2.0 - min_y * scale

    out_entries = {}
    for did, name, proj_rings in raw_items:
        ring_infos = []
        for pr in proj_rings:
            scaled = [(x * scale + off_x, y * scale + off_y) for x, y in pr]
            area, centroid = ring_area_and_centroid(scaled)
            simp = douglas_peucker(scaled, SIMPLIFY_TOL)
            if len(simp) >= 3:
                ring_infos.append((area, centroid, simp))

        ring_infos.sort(key=lambda t: t[0], reverse=True)
        # Keep significant polygons or at least the largest one
        kept = [r for r in ring_infos if r[0] >= MIN_POLY_AREA]
        if not kept and ring_infos:
            kept = [ring_infos[0]]

        # Cap extra tiny islands so SVG stays fast and crisp (max 8 rings per district)
        kept = kept[:8]

        path_parts = []
        for _, _, pts in kept:
            # Remove duplicate closing point if identical
            if len(pts) > 2 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 0.05:
                pts = pts[:-1]
            cmds = [f"M{pts[0][0]:.1f},{pts[0][1]:.1f}"]
            for px, py in pts[1:]:
                cmds.append(f"L{px:.1f},{py:.1f}")
            cmds.append("Z")
            path_parts.append("".join(cmds))

        _, (cx, cy), _ = kept[0]
        out_entries[did] = {
            "d": " ".join(path_parts),
            "cx": round(cx, 1),
            "cy": round(cy, 1),
        }

    assert len(out_entries) == 64, f"Expected 64 unique district IDs, got {len(out_entries)}"

    os.makedirs("src/data", exist_ok=True)
    out_path = os.path.join("src", "data", "bdMapPaths.ts")
    with open(out_path, "w", encoding="utf-8") as fp:
        fp.write("// Auto-generated by scripts/generate-bd-map.py from geoBoundaries BGD ADM2.\n")
        fp.write("// Do not edit manually.\n\n")
        fp.write('export const BD_MAP_VIEWBOX = "0 0 500 660";\n\n')
        fp.write("export interface DistrictMapPath {\n")
        fp.write("  d: string;\n")
        fp.write("  cx: number;\n")
        fp.write("  cy: number;\n")
        fp.write("}\n\n")
        fp.write("export const BD_MAP_PATHS: Record<string, DistrictMapPath> = {\n")
        for did in sorted(out_entries.keys()):
            e = out_entries[did]
            fp.write(f'  "{did}": {{ d: "{e["d"]}", cx: {e["cx"]}, cy: {e["cy"]} }},\n')
        fp.write("};\n")

    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"Wrote {out_path} ({len(out_entries)} districts, {size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
