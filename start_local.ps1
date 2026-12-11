# Brunei Mobility Lab — Local-First Launcher (Windows PowerShell)
param(
    [int]$Port = 8000,
    [string]$HostAddr = "127.0.0.1"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Py = Join-Path $Root ".venv\Scripts\python.exe"
if (-not (Test-Path $Py)) {
    Write-Error "Virtual environment missing at $Py. Run: python -m venv .venv; .\.venv\Scripts\pip.exe install -r requirements.txt"
}

Write-Host "Starting Brunei Mobility Lab on http://${HostAddr}:${Port} ..." -ForegroundColor Cyan
Write-Host "  - Interactive 3D/2D Simulator: http://${HostAddr}:${Port}/" -ForegroundColor Green
Write-Host "  - OpenAPI v1 Docs:             http://${HostAddr}:${Port}/docs" -ForegroundColor Green
Write-Host "  - Offline Concept Demo:        http://${HostAddr}:${Port}/demo/index.html" -ForegroundColor Yellow

& $Py -m uvicorn backend.main:app --host $HostAddr --port $Port
