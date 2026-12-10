# Envía los 3 avisos del enunciado, en orden, con curl.exe (incluido en Windows 10/11).
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\probar_avisos.ps1 [-Url http://localhost:8000]
param([string]$Url = "http://localhost:8000")
$raiz = Split-Path -Parent $PSScriptRoot
$aviso1 = Join-Path $raiz "data\avisos\aviso1.json"
$aviso3 = Join-Path $raiz "data\avisos\aviso3.json"
$firma1 = "a8e551e20f83ae7355dda46020063f2bd25b8f89227ff51ca001c8a7f6d89c30"
$firma3 = "f8013a32cf5950d670224038755a7aa776ab9dfb526c30b54e828ec0467caaf5"

foreach ($p in @(@("Aviso 1", $aviso1, $firma1), @("Aviso 2 (mismo contenido y firma del 1)", $aviso1, $firma1), @("Aviso 3", $aviso3, $firma3))) {
    Write-Host "== $($p[0])" -ForegroundColor Cyan
    # --data-binary envía el archivo byte a byte, sin cambiar espacios ni saltos.
    curl.exe -s -w "`nHTTP %{http_code}`n" -X POST "$Url/api/avisos" `
        -H "Content-Type: application/json" -H "X-Firma: $($p[2])" --data-binary "@$($p[1])"
}
