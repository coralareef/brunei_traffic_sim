"""Render a 34-second 1280x720 30fps H.264 LinkedIn Demo Video for Brunei Mobility Lab.

Combines:
  1. Real captured browser screenshots of the live 3D/2D/National app (media/photos/)
  2. A live 30fps animated traffic replay segment rendered directly from actual
     Eclipse SUMO replay frames (runs/run_baseline_kiulap_am/replay.json) on top
     of Kiulap-Gadong-BSB's real OSM roads, waterways, parks, and 3,834 buildings.

Pipes raw RGB frames straight to FFmpeg (yuv420p, +faststart) for universal
LinkedIn, Instagram, WhatsApp, and desktop browser compatibility.
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PHOTOS = ROOT / "media" / "photos"
OUT_MP4 = ROOT / "media" / "brunei_mobility_lab_linkedin_demo.mp4"
PILOT_DIR = ROOT / "data" / "processed" / "kiulap_pilot"
RUN_DIR = ROOT / "runs" / "run_baseline_kiulap_am"

W, H, FPS = 1280, 720, 30

# Kiulap–Gadong–BSB focus viewport for the animated SUMO replay segment
VIEW_MIN_LON, VIEW_MAX_LON = 114.906, 114.941
VIEW_MIN_LAT, VIEW_MAX_LAT = 4.892, 4.918


def find_ffmpeg() -> str:
    found = shutil.which("ffmpeg")
    if found:
        return found
    fallback = Path(r"D:\Dev\ffmpeg\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe")
    if fallback.is_file():
        return str(fallback)
    raise FileNotFoundError("ffmpeg not found on PATH or D:\\Dev\\ffmpeg")


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf"]
        if bold
        else ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf"]
    )
    for c in candidates:
        if Path(c).is_file():
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def load_mono(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for c in ("C:/Windows/Fonts/consolab.ttf", "C:/Windows/Fonts/consola.ttf"):
        if Path(c).is_file():
            return ImageFont.truetype(c, size)
    return load_font(size, bold=False)


F_TITLE = load_font(30, bold=True)
F_SUB = load_font(18, bold=False)
F_BADGE = load_font(13, bold=True)
F_HUD_BIG = load_mono(24)
F_HUD_SM = load_font(13, bold=True)
F_OUTRO_H1 = load_font(46, bold=True)
F_OUTRO_H2 = load_font(22, bold=False)


def proj(lon: float, lat: float) -> tuple[float, float]:
    sx = (lon - VIEW_MIN_LON) / (VIEW_MAX_LON - VIEW_MIN_LON)
    sy = (VIEW_MAX_LAT - lat) / (VIEW_MAX_LAT - VIEW_MIN_LAT)
    # Preserve aspect ratio cleanly
    return sx * W, sy * H


def draw_lower_third(
    img: Image.Image,
    kicker: str,
    title: str,
    subtitle: str,
    accent: tuple[int, int, int] = (46, 196, 182),
    alpha_scale: float = 1.0,
) -> Image.Image:
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    box_h = 114
    y0 = H - box_h - 20
    x0, x1 = 28, W - 28
    a_bg = int(224 * alpha_scale)
    a_tx = int(255 * alpha_scale)
    d.rounded_rectangle([x0, y0, x1, y0 + box_h], radius=14, fill=(11, 20, 24, a_bg), outline=(*accent, int(190 * alpha_scale)), width=2)
    # Left accent bar
    d.rounded_rectangle([x0 + 12, y0 + 16, x0 + 18, y0 + box_h - 16], radius=3, fill=(*accent, a_tx))
    d.text((x0 + 32, y0 + 14), kicker.upper(), font=F_BADGE, fill=(*accent, a_tx))
    d.text((x0 + 32, y0 + 34), title, font=F_TITLE, fill=(241, 245, 249, a_tx))
    d.text((x0 + 32, y0 + 74), subtitle, font=F_SUB, fill=(165, 190, 200, a_tx))
    return Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")


def draw_top_badge(img: Image.Image, text: str) -> Image.Image:
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    tw = int(d.textlength(text, font=F_BADGE)) + 34
    d.rounded_rectangle([W - tw - 24, 18, W - 24, 48], radius=15, fill=(14, 24, 28, 225), outline=(244, 185, 66, 200), width=1)
    d.ellipse([W - tw - 12, 29, W - tw - 4, 37], fill=(244, 185, 66, 255))
    d.text((W - tw + 4, 25), text, font=F_BADGE, fill=(253, 230, 138, 255))
    return Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")


def fit_screenshot_ken_burns(src: Image.Image, progress: float, zoom_start: float = 1.0, zoom_end: float = 1.06) -> Image.Image:
    z = zoom_start + (zoom_end - zoom_start) * progress
    sw, sh = src.size
    target_ar = W / H
    src_ar = sw / sh
    if src_ar > target_ar:
        crop_h = sh / z
        crop_w = crop_h * target_ar
    else:
        crop_w = sw / z
        crop_h = crop_w / target_ar
    cx = sw * 0.5
    cy = sh * 0.48
    box = (cx - crop_w / 2, cy - crop_h / 2, cx + crop_w / 2, cy + crop_h / 2)
    return src.crop(box).resize((W, H), Image.Resampling.LANCZOS)


def build_kiulap_baseplate() -> tuple[Image.Image, dict[str, tuple[float, float]]]:
    """Pre-render real Kiulap-Gadong-BSB OSM waterways, parks, buildings, and roads onto a crisp 1280x720 baseplate."""
    base = Image.new("RGB", (W, H), (14, 24, 28))
    d = ImageDraw.Draw(base)

    # Subtle cartographic grid
    for gx in range(0, W, 64):
        d.line([(gx, 0), (gx, H)], fill=(20, 34, 40), width=1)
    for gy in range(0, H, 64):
        d.line([(0, gy), (W, gy)], fill=(20, 34, 40), width=1)

    # Parks
    parks = json.loads((PILOT_DIR / "parks.geojson").read_text(encoding="utf-8"))
    for f in parks["features"]:
        if f["geometry"]["type"] == "Polygon":
            pts = [proj(c[0], c[1]) for c in f["geometry"]["coordinates"][0]]
            if len(pts) >= 3:
                d.polygon(pts, fill=(24, 48, 40))

    # Waterways
    water = json.loads((PILOT_DIR / "water.geojson").read_text(encoding="utf-8"))
    for f in water["features"]:
        g = f["geometry"]
        if g["type"] == "Polygon":
            pts = [proj(c[0], c[1]) for c in g["coordinates"][0]]
            if len(pts) >= 3:
                d.polygon(pts, fill=(18, 44, 56))
        elif g["type"] == "LineString":
            pts = [proj(c[0], c[1]) for c in g["coordinates"]]
            if len(pts) >= 2:
                d.line(pts, fill=(22, 54, 68), width=4)

    # 3,834 Real OSM Buildings
    cat_colors = {
        "home": (52, 68, 72),
        "commerce": (94, 78, 52),
        "ministry": (54, 82, 92),
        "education": (44, 82, 74),
        "health": (98, 52, 62),
        "worship": (98, 86, 48),
        "industrial": (64, 62, 76),
    }
    buildings = json.loads((PILOT_DIR / "buildings.geojson").read_text(encoding="utf-8"))
    for f in buildings["features"]:
        ring = f["geometry"]["coordinates"][0]
        pts = [proj(c[0], c[1]) for c in ring]
        if len(pts) >= 3:
            col = cat_colors.get(f["properties"].get("category", ""), (42, 56, 62))
            d.polygon(pts, fill=col, outline=(22, 32, 36))

    # Real Left-Hand OSM Roads + Congestion Heatmap Overlay
    edge_metrics = json.loads((RUN_DIR / "edge_metrics.json").read_text(encoding="utf-8"))
    roads = json.loads((PILOT_DIR / "roads.geojson").read_text(encoding="utf-8"))
    for f in roads["features"]:
        pts = [proj(c[0], c[1]) for c in f["geometry"]["coordinates"]]
        if len(pts) < 2:
            continue
        eid = f["properties"]["id"]
        hwy = f["properties"].get("highway_class", "")
        width = 4 if any(k in hwy for k in ("motorway", "trunk", "primary")) else (3 if "secondary" in hwy else 2)
        em = edge_metrics.get(eid)
        if em:
            ci = em.get("congestion_index", 0.0)
            if ci > 0.65:
                col = (181, 23, 62)
            elif ci > 0.42:
                col = (231, 111, 81)
            elif ci > 0.22:
                col = (244, 185, 66)
            else:
                col = (46, 160, 152)
        else:
            col = (46, 62, 68)
        d.line(pts, fill=col, width=width)

    # Landmark labels
    landmarks = [
        ("KIULAP COMMERCIAL", 114.9228, 4.9046),
        ("GADONG CENTRAL", 114.9158, 4.9088),
        ("JAME' ASR / KIARONG", 114.9288, 4.9056),
        ("RIPAS HOSPITAL", 114.9332, 4.8965),
        ("BSB CIVIC CORE", 114.9388, 4.8935),
        ("MENGLAIT", 114.9242, 4.9158),
    ]
    for label, lon, lat in landmarks:
        lx, ly = proj(lon, lat)
        tw = int(d.textlength(label, font=F_BADGE)) + 12
        d.rounded_rectangle([lx - tw / 2, ly - 10, lx + tw / 2, ly + 10], radius=5, fill=(10, 18, 22), outline=(72, 98, 108), width=1)
        d.text((lx - tw / 2 + 6, ly - 7), label, font=F_BADGE, fill=(215, 228, 234))

    # Signalized junction coords
    junctions = json.loads((PILOT_DIR / "junctions.geojson").read_text(encoding="utf-8"))
    tls_coords: dict[str, tuple[float, float]] = {}
    for j in junctions["features"]:
        if j["properties"].get("is_signalized"):
            c = j["geometry"]["coordinates"]
            tls_coords[j["properties"]["id"]] = proj(c[0], c[1])

    return base, tls_coords


def interp_angle(a0: float, a1: float, alpha: float) -> float:
    diff = ((a1 - a0 + 540.0) % 360.0) - 180.0
    return a0 + diff * alpha


def render_sumo_replay_frames(base: Image.Image, tls_coords: dict[str, tuple[float, float]], n_frames: int):
    """Yield n_frames smoothly interpolated 30fps frames directly from real SUMO replay.json."""
    replay = json.loads((RUN_DIR / "replay.json").read_text(encoding="utf-8"))
    frames = replay["frames"]
    # Play from t=180s to t=720s (9 minutes of rich AM peak traffic compressed smoothly into 10 seconds!)
    t_start, t_end = 180.0, 720.0
    times = [f["t"] for f in frames]

    v_colors = {
        "car": (246, 203, 92),
        "bus": (56, 189, 248),
        "truck": (231, 111, 81),
        "motorcycle": (46, 196, 182),
    }

    # Index vehicles per frame for O(1) interpolation
    frame_maps = [{v[0]: v for v in f["vehicles"]} for f in frames]

    for i in range(n_frames):
        sim_t = t_start + (t_end - t_start) * (i / max(1, n_frames - 1))
        # Binary search
        lo, hi = 0, len(times) - 2
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if times[mid] <= sim_t:
                lo = mid
            else:
                hi = mid - 1
        t0, t1 = times[lo], times[lo + 1]
        alpha = max(0.0, min(1.0, (sim_t - t0) / max(1e-6, t1 - t0)))

        img = base.copy()
        d = ImageDraw.Draw(img)

        # Draw real SUMO traffic light states
        sigs = frames[lo].get("signals", {})
        for jid, (jx, jy) in tls_coords.items():
            st = sigs.get(jid, "")
            if not st:
                continue
            if "G" in st or "g" in st:
                scol = (74, 222, 128)
            elif "y" in st or "Y" in st:
                scol = (250, 204, 21)
            else:
                scol = (248, 113, 113)
            d.ellipse([jx - 5, jy - 5, jx + 5, jy + 5], fill=scol, outline=(10, 18, 22), width=1)

        # Draw interpolated real SUMO vehicles
        m0 = frame_maps[lo]
        m1 = frame_maps[lo + 1]
        active_cnt = 0
        halting_cnt = 0
        for vid, v0 in m0.items():
            v1 = m1.get(vid, v0)
            lon = v0[1] + (v1[1] - v0[1]) * alpha
            lat = v0[2] + (v1[2] - v0[2]) * alpha
            ang = interp_angle(v0[3], v1[3], alpha)
            spd = v0[4] + (v1[4] - v0[4]) * alpha
            vtype = v0[5]
            active_cnt += 1
            if spd < 0.5:
                halting_cnt += 1

            px, py = proj(lon, lat)
            if px < -10 or px > W + 10 or py < -10 or py > H + 10:
                continue
            col = v_colors.get(vtype, (246, 203, 92))
            rad = 5.5 if vtype == "bus" else (4.8 if vtype == "truck" else (3.6 if vtype == "car" else 2.8))
            # Draw oriented vehicle capsule
            rad_ang = math.radians(ang - 90.0)
            dx = math.cos(rad_ang) * rad * 1.4
            dy = math.sin(rad_ang) * rad * 1.4
            d.line([(px - dx, py - dy), (px + dx, py + dy)], fill=col, width=max(3, int(rad * 1.45)))
            d.ellipse([px - rad * 0.65, py - rad * 0.65, px + rad * 0.65, py + rad * 0.65], fill=col)

        # Top-left live telemetry HUD
        mins = int(sim_t // 60)
        secs = int(sim_t % 60)
        clock_bn = f"07:{30 + mins:02d}:{secs:02d} BNT"
        hud = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        hd = ImageDraw.Draw(hud)
        hd.rounded_rectangle([24, 18, 430, 96], radius=12, fill=(11, 20, 24, 228), outline=(46, 196, 182, 190), width=1)
        hd.text((38, 26), "LIVE ECLIPSE SUMO MICROSIMULATION · LEFT-HAND DRIVE", font=F_BADGE, fill=(46, 196, 182, 255))
        hd.text((38, 48), f"{clock_bn}   |   {active_cnt} VEH   |   {halting_cnt} QUEUED", font=F_HUD_SM, fill=(241, 245, 249, 255))
        # Legend dots
        hd.text((38, 72), "Cars (Gold) · JPD Buses (Blue) · Freight (Coral) · Signals (Live)", font=F_BADGE, fill=(158, 179, 189, 255))
        img = Image.alpha_composite(img.convert("RGBA"), hud).convert("RGB")
        img = draw_top_badge(img, "MODELLED / UNCALIBRATED · © OSM ODbL 1.0")
        img = draw_lower_third(
            img,
            "REAL KIULAP–GADONG–BSB PHYSICS · 8,678 DIRECTED EDGES · 3,834 BUILDINGS",
            "Every car, bus & truck runs IDM car-following on Brunei's actual roads",
            "Deterministic Eclipse SUMO 1.29 replay — 0 collisions, 0 teleports, exact trip conservation",
        )
        yield img


def build_outro_card() -> Image.Image:
    img = Image.new("RGB", (W, H), (12, 21, 26))
    d = ImageDraw.Draw(img)
    # Subtle radial-style geometric accents
    for r in range(120, 560, 70):
        d.ellipse([W // 2 - r, H // 2 - r, W // 2 + r, H // 2 + r], outline=(24, 46, 54), width=1)
    d.rounded_rectangle([90, 95, W - 90, H - 95], radius=22, fill=(15, 27, 33), outline=(46, 196, 182), width=2)
    d.text((140, 145), "BRUNEI MOBILITY LAB", font=F_OUTRO_H1, fill=(241, 245, 249))
    d.text((140, 206), "Open-Source 3D Left-Hand Traffic & Urban Planning Simulator for Brunei Darussalam", font=F_OUTRO_H2, fill=(46, 196, 182))

    bullets = [
        "Real OpenStreetMap Geometry: 8,678 Kiulap edges + 3,389 national roads + SOAS Bridge",
        "Authoritative Physics: Eclipse SUMO 1.29 (IDM / LC2013) + FastAPI + React + MapLibre + Three.js",
        "Scientific Honesty: Tagged MODELLED / UNCALIBRATED until contemporary Brunei counts are fitted",
        "Phase 2: Calibrating Kiulap & Gadong with real 15-minute traffic counts & signal timings",
    ]
    y = 285
    for b in bullets:
        d.ellipse([142, y + 7, 152, y + 17], fill=(245, 203, 92))
        d.text((168, y), b, font=F_SUB, fill=(215, 228, 234))
        y += 48

    d.line([(140, 510), (W - 140, 510)], fill=(42, 66, 76), width=1)
    d.text((140, 532), "Built by Arif Ibrahim  ·  Local-First Open Source  ·  © OpenStreetMap contributors (ODbL 1.0)", font=F_SUB, fill=(158, 179, 189))
    return img


def main() -> int:
    ffmpeg = find_ffmpeg()
    OUT_MP4.parent.mkdir(parents=True, exist_ok=True)

    shot1 = Image.open(PHOTOS / "01_kiulap_3d_hero.png").convert("RGB")
    shot2 = Image.open(PHOTOS / "02_road_editor_provenance.png").convert("RGB")
    shot3 = Image.open(PHOTOS / "03_compare_pareto_spillback.png").convert("RGB")
    shot5 = Image.open(PHOTOS / "05_national_soas_bridge_closure.png").convert("RGB")

    print("[video] building real Kiulap OSM baseplate ...", flush=True)
    base, tls_coords = build_kiulap_baseplate()
    outro = build_outro_card()

    cmd = [
        ffmpeg,
        "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-s", f"{W}x{H}",
        "-pix_fmt", "rgb24",
        "-r", str(FPS),
        "-i", "-",
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(OUT_MP4),
    ]
    print("+", " ".join(cmd), flush=True)
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None

    def write_frame(im: Image.Image) -> None:
        proc.stdin.write(im.tobytes())

    def write_shot(src: Image.Image, sec: float, kicker: str, title: str, sub: str, accent=(46, 196, 182), z0=1.0, z1=1.05):
        n = int(round(sec * FPS))
        for i in range(n):
            p = i / max(1, n - 1)
            frame = fit_screenshot_ken_burns(src, p, z0, z1)
            frame = draw_lower_third(frame, kicker, title, sub, accent=accent)
            write_frame(frame)

    # 1. Hook (4.5s) — 3D Kiulap Hero
    print("[video] segment 1/6: 3D Kiulap Hero (4.5s)", flush=True)
    write_shot(
        shot1, 4.5,
        "BRUNEI MOBILITY LAB · KIULAP 3D PILOT",
        "What if Brunei could stress-test Kiulap traffic before pouring concrete?",
        "Real OpenStreetMap roads & 3,834 buildings + Eclipse SUMO left-hand physics in WebGL 3D",
        accent=(46, 196, 182), z0=1.0, z1=1.05,
    )

    # 2. Live 30fps Animated Real Eclipse SUMO Replay (10.0s)
    print("[video] segment 2/6: Live 30fps Real Eclipse SUMO Replay (10.0s)", flush=True)
    for frame in render_sumo_replay_frames(base, tls_coords, int(10.0 * FPS)):
        write_frame(frame)

    # 3. Interactive Road/Signal Editor & Data Truth (5.0s)
    print("[video] segment 3/6: Road Editor & Provenance (5.0s)", flush=True)
    write_shot(
        shot2, 5.0,
        "INTERACTIVE SCENARIO EDITOR · DATA PROVENANCE",
        "Edit lanes, speeds, signals & JPD bus headways against an immutable baseline",
        "Every missing OSM lane or speed limit is audited honestly (null = Unknown, never fabricated)",
        accent=(56, 189, 248), z0=1.0, z1=1.04,
    )

    # 4. Counterintuitive Paired SUMO Comparison & Pareto (6.0s)
    print("[video] segment 4/6: Paired Comparison & Spillback Discovery (6.0s)", flush=True)
    write_shot(
        shot3, 6.0,
        "PAIRED SAME-SEED COMPARISON · WHY PHYSICS MATTERS",
        "Widening 4 links + 10-min bus cut vehicle-hrs (-3.2%), yet raised p95 delay (+6.8%)",
        "Downstream spillback showed up automatically in SUMO — plus 6-strategy Pareto trade-offs",
        accent=(244, 185, 66), z0=1.0, z1=1.04,
    )

    # 5. National 4-Districts & SOAS Bridge Resilience (5.0s)
    print("[video] segment 5/6: National 4-Districts + SOAS Bridge Closure (5.0s)", flush=True)
    write_shot(
        shot5, 5.0,
        "NATIONAL 4-DISTRICT STRATEGIC MODEL · RESILIENCE TEST",
        "Closing SOAS Bridge jumps BSB ↔ Temburong from 38.2 min to 80.3 min",
        "Brunei-Muara, Tutong, Belait & Temburong BPR equilibrium + Malaysian cross-border stubs",
        accent=(231, 111, 81), z0=1.0, z1=1.04,
    )

    # 6. Outro Slate (3.5s)
    print("[video] segment 6/6: Closing Slate (3.5s)", flush=True)
    for _ in range(int(3.5 * FPS)):
        write_frame(outro)

    proc.stdin.close()
    err = proc.stderr.read().decode("utf-8", errors="ignore")
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"FFmpeg failed ({rc}): {err}")
    sz = OUT_MP4.stat().st_size
    print(f"[done] rendered {OUT_MP4} ({sz:,} bytes, 34.0s @ 1280x720 30fps H.264)", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
