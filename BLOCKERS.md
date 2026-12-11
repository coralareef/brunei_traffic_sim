# Active Blockers & Data Gaps

1. **Reference YouTube Video Inaccessible (`M0` — Recorded, Proceeding Clean-Room)**
   - URL: `https://youtube.com/watch?v=LHUiTukoQEg`
   - Exact failure (2026-12-10T23:21:18Z): Direct browser navigation immediately redirected to `https://www.google.com/sorry/index?...` (automated-traffic bot check). Public web search returned no video title/metadata, and no `GEMINI_API_KEY`/`GOOGLE_API_KEY` or local authorized video file is configured.
   - Impact: Original game identity, audio, and exact frames remain `UNKNOWN`. Proceeding with documented clean-room design (`docs/reference_report.md`).

2. **No Contemporary Raw Brunei Road-Level Traffic Counts (`M2` / `M5` — Open Data Gap)**
   - No contemporary directional 15-minute traffic counts, junction turning-movement counts, or PWD/JKR signal timing sheets are publicly downloadable without agency request.
   - Impact: Model calibration pipeline (GEH, MAE, residual plots, train/holdout split) will be fully implemented and fixture-tested, while all Brunei pilot/national simulation runs remain explicitly tagged `MODELLED / UNCALIBRATED` with `HISTORICAL_OBSERVED` benchmarks (MTIC 2012, DEPS 2021/2025, UTB 2025 abstract) displayed strictly as contextual references.

3. **No Official Machine-Readable GTFS Feed for JPD Public Buses (`M1` / `M6` — Open Data Gap)**
   - JPD publishes bus route descriptions on web pages without an official GTFS zip feed.
   - Impact: Pilot and district bus corridors derived from OSM `route=bus` relations and documented JPD corridor definitions will be explicitly tagged `MAP_MAPPED` (geometry) and `ASSUMED` (headways/schedules) until verified against official agency timetables.

4. **Windows Store Python Alias Inside AppContainer Sandbox (Workaround Active)**
   - Windows Store `python.exe` alias in `%LOCALAPPDATA%\Microsoft\WindowsApps` returns access denied inside the standard sandbox; installing `.venv` and running pip/network acquisition uses repo-local `.venv` with minimal unsandboxed invocations only where required by OS ACLs or network downloads.
