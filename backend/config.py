"""Core configuration, paths, constants, and data-truth provenance enums."""
from __future__ import annotations

import os
import shutil
from enum import Enum
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"
PILOT_DIR = PROCESSED_DIR / "kiulap_pilot"
NATIONAL_DIR = PROCESSED_DIR / "brunei_national"
SCENARIOS_DIR = DATA_DIR / "scenarios"
RUNS_DIR = ROOT_DIR / "runs"
EXPORTS_DIR = DATA_DIR / "exports"
MANIFEST_PATH = DATA_DIR / "sources_manifest.json"
HISTORICAL_BENCHMARKS_PATH = DATA_DIR / "historical_benchmarks.csv"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"

CRS_INTERCHANGE = "EPSG:4326"
CRS_METRIC_LOCAL = "EPSG:32650"
DRIVING_SIDE = "left"
TIMEZONE = "Asia/Brunei"


class DataTruthStatus(str, Enum):
    OBSERVED = "OBSERVED"
    HISTORICAL_OBSERVED = "HISTORICAL_OBSERVED"
    MAP_MAPPED = "MAP_MAPPED"
    MODELLED = "MODELLED"
    ASSUMED = "ASSUMED"
    PROPOSED = "PROPOSED"
    UNKNOWN = "UNKNOWN"


class CalibrationState(str, Enum):
    UNCALIBRATED = "MODELLED / UNCALIBRATED"
    PARTIALLY_CALIBRATED = "MODELLED / PARTIALLY_CALIBRATED"
    CALIBRATED = "CALIBRATED_TO_OBSERVATIONS"


def find_sumo_binary(name: str = "sumo") -> str:
    """Locate Eclipse SUMO binary (sumo or netconvert) preferring repo-local .venv."""
    exe_name = f"{name}.exe" if os.name == "nt" else name
    candidates = [
        ROOT_DIR / ".venv" / "Scripts" / exe_name,
        ROOT_DIR / ".venv" / "bin" / exe_name,
        ROOT_DIR / ".venv" / "Lib" / "site-packages" / "sumo" / "bin" / exe_name,
    ]
    for c in candidates:
        if c.is_file():
            return str(c)
    try:
        import sumo  # type: ignore

        p = Path(sumo.SUMO_HOME) / "bin" / exe_name
        if p.is_file():
            return str(p)
    except Exception:
        pass
    which = shutil.which(name)
    if which:
        return which
    raise FileNotFoundError(
        f"SUMO binary '{name}' not found. Install eclipse-sumo inside .venv."
    )


def ensure_dirs() -> None:
    for d in (SCENARIOS_DIR, RUNS_DIR, EXPORTS_DIR):
        d.mkdir(parents=True, exist_ok=True)
