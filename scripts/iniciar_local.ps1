# Alternativa sin Docker (Windows): requiere Python 3.12+ y Node.js 20+.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\iniciar_local.ps1
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
if (-not (Test-Path .venv)) { python -m venv .venv }
.\.venv\Scripts\python -m pip install -q -r backend\requirements.txt
Push-Location frontend
if (-not (Test-Path node_modules)) { npm ci }
npm run build
Pop-Location
if (-not $env:SUDCORP_HMAC_SECRET) {
    # Toma la clave del archivo .env si existe.
    if (Test-Path .env) {
        Get-Content .env | Where-Object { $_ -match '^SUDCORP_HMAC_SECRET=' } | ForEach-Object { $env:SUDCORP_HMAC_SECRET = $_.Split('=', 2)[1] }
    }
}
if (-not $env:SUDCORP_HMAC_SECRET) { Write-Warning "Falta SUDCORP_HMAC_SECRET: copie .env.example a .env" }
Set-Location backend
..\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
