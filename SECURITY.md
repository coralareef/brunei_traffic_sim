# Security Policy — Brunei Mobility Lab (`brunei_traffic_sim`)

## Architecture & Threat Model
Brunei Mobility Lab is a **100% local-first, read/simulate-only open-source application**:
- **No user accounts, login, payments, databases, or cloud credentials** exist in this repository.
- **No API keys or secrets** are required or stored anywhere in the codebase.
- **Localhost-only by default:** `uvicorn` binds strictly to `127.0.0.1:8000` with CORS restricted to local origins (`127.0.0.1` / `localhost`). It is not designed to be exposed directly to the public internet without an authenticating reverse proxy.
- **No telemetry or tracking:** Zero analytics, zero external ad/font/tile requests during offline operation.
- **Strict path validation:** All API identifiers (`run_id`, `scenario_id`, `feature_id`, `export_id`) reject directory traversal (`/`, `\`, `..`).

## Reporting a Vulnerability
If you discover a security bug (e.g., unsafe XML/path parsing, CORS issue, or dependency vulnerability), please open a private Security Advisory on GitHub (`Security -> Advisories -> Report a vulnerability`) or open an issue without posting exploit payloads against third-party systems.
