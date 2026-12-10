#!/usr/bin/env sh
# Envía los 3 avisos del enunciado, en orden. Uso: sh scripts/probar_avisos.sh [http://localhost:8000]
URL="${1:-http://localhost:8000}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
F1=a8e551e20f83ae7355dda46020063f2bd25b8f89227ff51ca001c8a7f6d89c30
F3=f8013a32cf5950d670224038755a7aa776ab9dfb526c30b54e828ec0467caaf5
echo "== Aviso 1";  curl -s -w "\nHTTP %{http_code}\n" -X POST "$URL/api/avisos" -H "Content-Type: application/json" -H "X-Firma: $F1" --data-binary "@$DIR/data/avisos/aviso1.json"
echo "== Aviso 2";  curl -s -w "\nHTTP %{http_code}\n" -X POST "$URL/api/avisos" -H "Content-Type: application/json" -H "X-Firma: $F1" --data-binary "@$DIR/data/avisos/aviso1.json"
echo "== Aviso 3";  curl -s -w "\nHTTP %{http_code}\n" -X POST "$URL/api/avisos" -H "Content-Type: application/json" -H "X-Firma: $F3" --data-binary "@$DIR/data/avisos/aviso3.json"
