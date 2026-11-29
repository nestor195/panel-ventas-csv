#!/usr/bin/env bash
# Prueba de humo de la API (requiere php, curl y python3). Usa una base SQLite temporal.
#   bash tests/smoke.sh
set -u
cd "$(dirname "$0")/.."
PHP=${PHP:-php}
PORT=${PORT:-8112}
DB=$(mktemp -u /tmp/pv-smoke-XXXXXX.sqlite)
export PV_SQLITE_PATH=$DB
$PHP -S localhost:$PORT -t public public/index.php >/dev/null 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null; rm -f "$DB" /tmp/pv-out /tmp/pv-x.xlsx /tmp/pv-x.csv' EXIT
sleep 1
B=http://localhost:$PORT/api
pass=0; fail=0
jget() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   - $1"; else fail=$((fail+1)); echo "FAIL - $1 (esperado '$2', obtenido '$3')"; fi; }
code() { curl -s -o /tmp/pv-out -w '%{http_code}' "$@"; }
out() { cat /tmp/pv-out; }
val() { code "$1" >/dev/null; out | jget "$2"; }
up() { code -F "file=@$1" $B/import; }

check "carga inicial de ejemplo = 430 filas" 430 "$(val $B/filters "d['rows']")"
check "regiones disponibles" 5 "$(val $B/filters "len(d['regions'])")"
check "resumen: facturación total" True "$(val $B/summary "d['revenue']==199010400")"
check "resumen: 11 meses" 11 "$(val $B/summary "len(d['by_month'])")"
check "resumen: suma por categoría = total" True "$(val $B/summary "abs(sum(c['revenue'] for c in d['by_category'])-d['revenue'])<0.01")"
check "resumen: suma por región = total" True "$(val $B/summary "abs(sum(c['revenue'] for c in d['by_region'])-d['revenue'])<0.01")"
check "resumen: suma por mes = total" True "$(val $B/summary "abs(sum(c['revenue'] for c in d['by_month'])-d['revenue'])<0.01")"
check "filtro por región" True "$(val "$B/summary?region=C%C3%B3rdoba" "0<d['orders']<430")"
check "filtro por fechas" True "$(val "$B/summary?from=2026-03-01&to=2026-03-31" "len(d['by_month'])==1 and d['by_month'][0]['month']=='2026-03'")"
check "filtro de fecha inválido => 422" 422 "$(code "$B/summary?from=ayer")"
check "listado paginado" 25 "$(val "$B/sales?page=2" "len(d['rows'])")"
check "listado: total de páginas" 18 "$(val "$B/sales" "d['pages']")"

check "importar CSV sucio => 201" 201 "$(up tests/fixtures/sucio.csv)"
check "  detecta separador ;" ";" "$(out | jget "d['delimiter']")"
check "  filas válidas = 3" 3 "$(out | jget "d['rows_ok']")"
check "  filas descartadas = 4" 4 "$(out | jget "d['rows_skipped']")"
check "  precio '1.234,50' leído bien" True "$(val "$B/sales?per=100&from=2026-03-15&to=2026-03-15" "d['rows'][0]['unit_price']==1234.5")"
check "  precio '\$ 99,90' leído bien" True "$(val "$B/sales?per=100&from=2026-03-20&to=2026-03-20" "d['rows'][0]['unit_price']==99.9 and d['rows'][0]['region']=='Sin región'")"
check "importar CSV Latin-1 => 201" 201 "$(up tests/fixtures/latin1.csv)"
check "  acento recuperado" True "$(val "$B/sales?from=2026-04-01&to=2026-04-01" "d['rows'][0]['product']=='Cámara'")"
check "importar sin columnas obligatorias => 422" 422 "$(up tests/fixtures/sin-columnas.csv)"
check "importar XLSX limpio => 201" 201 "$(up sample-data/ventas-diciembre-2025.xlsx)"
check "  36 filas OK" 36 "$(out | jget "d['rows_ok']")"
check "importar XLSX con filas malas => 201" 201 "$(up tests/fixtures/mixto.xlsx)"
check "  fechas de Excel y texto leídas (3 OK)" 3 "$(out | jget "d['rows_ok']")"
check "  2 descartadas (fecha inválida y celda con fórmula sin valor)" 2 "$(out | jget "d['rows_skipped']")"
check "importar formato no soportado => 422" 422 "$(code -F 'file=@.gitignore' $B/import)"
check "importar sin archivo => 422" 422 "$(code -X POST $B/import)"
check "historial de importaciones" True "$(val $B/imports "len(d['imports'])>=5")"

check "importar CSV con fórmulas => 201" 201 "$(up tests/fixtures/formulas.csv)"
check "export detalle CSV => 200" 200 "$(code "$B/export?format=csv&report=detail")"
check "  CSV con BOM y encabezado" True "$(head -c 3 /tmp/pv-out | xxd -p | grep -q efbbbf && echo True || echo False)"
check "  CSV neutraliza fórmulas" True "$(python3 -c "t=open('/tmp/pv-out',encoding='utf-8').read(); print(\"'=cmd|calc\" in t and \"'+SUMA(1)\" in t)")"
code "$B/export?format=xlsx&report=detail" -o /tmp/pv-x.xlsx >/dev/null; cp /tmp/pv-out /tmp/pv-x.xlsx
check "export detalle XLSX abre con openpyxl" True "$(python3 -c "
import openpyxl
ws=openpyxl.load_workbook('/tmp/pv-x.xlsx').active
print(ws.max_row>400 and ws['A1'].value=='Fecha' and ws['H1'].value=='Total')" 2>&1 | tail -1)"
check "export resumen CSV => 200" 200 "$(code "$B/export?format=csv&report=summary&region=Mendoza")"
check "  resumen incluye secciones" True "$(grep -q 'Por categoría' /tmp/pv-out && grep -q 'Top vendedores' /tmp/pv-out && echo True || echo False)"
check "export resumen XLSX => 200" 200 "$(code "$B/export?format=xlsx&report=summary")"
check "export formato inválido => 422" 422 "$(code "$B/export?format=pdf")"

check "reset con ejemplo => 200" 200 "$(code -X POST "$B/reset?sample=1")"
check "  vuelve a 430 filas" 430 "$(val $B/filters "d['rows']")"
check "reset vacío => 200" 200 "$(code -X POST "$B/reset")"
check "  base vacía" 0 "$(val $B/filters "d['rows']")"
check "  resumen vacío no falla" 0 "$(val $B/summary "d['orders']")"

echo; echo "$pass pasaron, $fail fallaron"
[ $fail -eq 0 ]
