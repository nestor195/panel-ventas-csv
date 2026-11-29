<?php
/**
 * Importación de ventas desde CSV o Excel (.xlsx).
 *
 * - CSV: detecta separador (coma, punto y coma o tab) y BOM UTF-8.
 * - XLSX: lee la primera hoja con ZipArchive + SimpleXML (sin librerías externas).
 * - Encabezados flexibles en español o inglés (ver ALIASES).
 * - Cada fila se valida; las inválidas se descartan y se informa el motivo.
 */

final class Importer
{
    private const ALIASES = [
        'date'       => ['fecha', 'date', 'fecha_venta', 'sold_on', 'dia'],
        'product'    => ['producto', 'product', 'articulo', 'item', 'descripcion'],
        'category'   => ['categoria', 'category', 'rubro', 'familia'],
        'region'     => ['region', 'zona', 'provincia', 'sucursal'],
        'seller'     => ['vendedor', 'vendedora', 'seller', 'salesperson', 'rep'],
        'units'      => ['unidades', 'cantidad', 'units', 'qty', 'quantity', 'cant'],
        'unit_price' => ['precio', 'precio_unitario', 'unit_price', 'price', 'precio_unit', 'p_unitario'],
    ];
    private const REQUIRED = ['date', 'product', 'units', 'unit_price'];
    private const MAX_ERRORS_SHOWN = 20;

    /** Importa un archivo y devuelve el resumen. Lanza InvalidArgumentException si no se puede leer. */
    public static function import(PDO $pdo, array $config, string $path, string $originalName): array
    {
        $ext = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));
        if (!in_array($ext, ['csv', 'xlsx'], true)) {
            throw new InvalidArgumentException('Formato no soportado. Subí un archivo .csv o .xlsx.');
        }
        $meta = [];
        $rows = $ext === 'csv' ? self::readCsv($path, $meta) : self::readXlsx($path, $config);
        if (count($rows) < 2) {
            throw new InvalidArgumentException('El archivo no tiene datos (necesita encabezado y al menos una fila).');
        }
        if (count($rows) - 1 > $config['max_rows']) {
            throw new InvalidArgumentException('El archivo supera el máximo de ' . $config['max_rows'] . ' filas.');
        }

        $map = self::mapHeaders(array_shift($rows));
        $missing = array_values(array_diff(self::REQUIRED, array_keys($map)));
        if ($missing) {
            throw new InvalidArgumentException('Faltan columnas obligatorias: ' . implode(', ', $missing)
                . '. Se esperan: fecha, producto, unidades y precio (categoría, región y vendedor son opcionales).');
        }

        $pdo->beginTransaction();
        try {
            $pdo->prepare('INSERT INTO imports (filename, format, rows_read, rows_ok, rows_skipped, created_at) VALUES (?,?,0,0,0,?)')
                ->execute([mb_substr(basename($originalName), 0, 255), $ext, date('Y-m-d H:i:s')]);
            $importId = (int)$pdo->lastInsertId();
            $ins = $pdo->prepare('INSERT INTO sales (import_id, sold_on, month, product, category, region, seller, units, unit_price) VALUES (?,?,?,?,?,?,?,?,?)');

            $ok = 0;
            $errors = [];
            $skipped = 0;
            foreach ($rows as $i => $row) {
                $line = $i + 2; // fila en el archivo (1 = encabezado)
                if (self::isEmptyRow($row)) {
                    continue;
                }
                $res = self::validateRow($row, $map);
                if (is_string($res)) {
                    $skipped++;
                    if (count($errors) < self::MAX_ERRORS_SHOWN) {
                        $errors[] = ['row' => $line, 'reason' => $res];
                    }
                    continue;
                }
                $ins->execute([$importId, $res['date'], substr($res['date'], 0, 7), $res['product'], $res['category'],
                    $res['region'], $res['seller'], $res['units'], $res['unit_price']]);
                $ok++;
            }
            $read = $ok + $skipped;
            $pdo->prepare('UPDATE imports SET rows_read = ?, rows_ok = ?, rows_skipped = ? WHERE id = ?')
                ->execute([$read, $ok, $skipped, $importId]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        return [
            'import_id'    => $importId,
            'filename'     => basename($originalName),
            'format'       => $ext,
            'delimiter'    => $meta['delimiter'] ?? null,
            'columns'      => $map,
            'rows_read'    => $ok + $skipped,
            'rows_ok'      => $ok,
            'rows_skipped' => $skipped,
            'errors'       => $errors,
        ];
    }

    /** Carga el CSV de ejemplo incluido en el repo (se usa al crear la base SQLite). */
    public static function loadSample(PDO $pdo, array $config): array
    {
        return self::import($pdo, $config, __DIR__ . '/../sample-data/ventas-ejemplo.csv', 'ventas-ejemplo.csv');
    }

    // ---------- Lectura ----------

    private static function readCsv(string $path, array &$meta): array
    {
        $fh = fopen($path, 'rb');
        if (!$fh) {
            throw new InvalidArgumentException('No se pudo leer el archivo.');
        }
        $first = fgets($fh);
        rewind($fh);
        if ($first === false) {
            fclose($fh);
            return [];
        }
        if (str_starts_with($first, "\xEF\xBB\xBF")) {
            fseek($fh, 3);
            $first = substr($first, 3);
        }
        $counts = [',' => substr_count($first, ','), ';' => substr_count($first, ';'), "\t" => substr_count($first, "\t")];
        arsort($counts);
        $delim = array_key_first($counts);
        $meta['delimiter'] = $delim === "\t" ? 'tab' : $delim;

        $rows = [];
        while (($r = fgetcsv($fh, 0, $delim, '"', '')) !== false) {
            if ($r === [null]) {
                continue; // línea en blanco
            }
            $rows[] = array_map(fn($c) => self::toUtf8((string)$c), $r);
        }
        fclose($fh);
        return $rows;
    }

    /** Acepta UTF-8 o Latin-1 (típico de CSV exportados desde Excel viejo). */
    private static function toUtf8(string $s): string
    {
        return mb_check_encoding($s, 'UTF-8') ? $s : mb_convert_encoding($s, 'UTF-8', 'ISO-8859-1');
    }

    private static function readXlsx(string $path, array $config): array
    {
        if (!class_exists('ZipArchive')) {
            throw new InvalidArgumentException('Este servidor no tiene la extensión zip de PHP: importá el archivo como CSV.');
        }
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            throw new InvalidArgumentException('El archivo .xlsx no es válido.');
        }
        // Protección básica contra zip bombs: tamaño descomprimido total acotado.
        $total = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $total += $zip->statIndex($i)['size'];
        }
        if ($total > 100 * 1024 * 1024) {
            $zip->close();
            throw new InvalidArgumentException('El archivo .xlsx es demasiado grande al descomprimirse.');
        }

        $shared = [];
        $ssXml = $zip->getFromName('xl/sharedStrings.xml');
        if ($ssXml !== false) {
            $ss = self::xml($ssXml);
            foreach ($ss->si as $si) {
                $t = '';
                if (isset($si->t)) {
                    $t = (string)$si->t;
                } else {
                    foreach ($si->r as $r) {
                        $t .= (string)$r->t;
                    }
                }
                $shared[] = $t;
            }
        }
        $sheetName = $zip->locateName('xl/worksheets/sheet1.xml') !== false ? 'xl/worksheets/sheet1.xml' : null;
        if ($sheetName === null) {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $n = $zip->getNameIndex($i);
                if (preg_match('#^xl/worksheets/[^/]+\.xml$#', $n)) {
                    $sheetName = $n;
                    break;
                }
            }
        }
        $sheetXml = $sheetName ? $zip->getFromName($sheetName) : false;
        $zip->close();
        if ($sheetXml === false) {
            throw new InvalidArgumentException('No se encontró ninguna hoja en el .xlsx.');
        }

        $sheet = self::xml($sheetXml);
        $rows = [];
        foreach ($sheet->sheetData->row ?? [] as $row) {
            $cells = [];
            $maxIdx = -1;
            foreach ($row->c as $c) {
                $idx = self::colIndex((string)$c['r']);
                $type = (string)$c['t'];
                if ($type === 's') {
                    $val = $shared[(int)$c->v] ?? '';
                } elseif ($type === 'inlineStr') {
                    $val = (string)$c->is->t;
                } else {
                    $val = (string)$c->v;
                }
                $cells[$idx] = $val;
                $maxIdx = max($maxIdx, $idx);
            }
            $out = [];
            for ($k = 0; $k <= $maxIdx; $k++) {
                $out[] = $cells[$k] ?? '';
            }
            $rows[] = $out;
            if (count($rows) > $config['max_rows'] + 1) {
                break;
            }
        }
        return $rows;
    }

    private static function xml(string $s): SimpleXMLElement
    {
        $prev = libxml_use_internal_errors(true);
        // LIBXML_NONET evita acceso a red; no se habilitan entidades externas.
        $x = simplexml_load_string($s, SimpleXMLElement::class, LIBXML_NONET | LIBXML_COMPACT);
        libxml_use_internal_errors($prev);
        if ($x === false) {
            throw new InvalidArgumentException('El archivo .xlsx tiene XML inválido.');
        }
        return $x;
    }

    private static function colIndex(string $ref): int
    {
        preg_match('/^[A-Z]+/', strtoupper($ref), $m);
        $n = 0;
        foreach (str_split($m[0] ?? 'A') as $ch) {
            $n = $n * 26 + (ord($ch) - 64);
        }
        return $n - 1;
    }

    // ---------- Normalización y validación ----------

    private static function normHeader(string $h): string
    {
        $h = mb_strtolower(trim($h));
        $h = strtr($h, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n']);
        return trim(preg_replace('/[^a-z0-9]+/', '_', $h), '_');
    }

    /** @return array<string,int> campo => índice de columna */
    private static function mapHeaders(array $header): array
    {
        $map = [];
        foreach ($header as $idx => $h) {
            $n = self::normHeader((string)$h);
            foreach (self::ALIASES as $field => $aliases) {
                if (!isset($map[$field]) && in_array($n, $aliases, true)) {
                    $map[$field] = $idx;
                }
            }
        }
        return $map;
    }

    private static function isEmptyRow(array $row): bool
    {
        foreach ($row as $c) {
            if (trim((string)$c) !== '') {
                return false;
            }
        }
        return true;
    }

    /** @return array|string fila normalizada o motivo del descarte */
    private static function validateRow(array $row, array $map)
    {
        $get = fn(string $f) => isset($map[$f]) ? trim((string)($row[$map[$f]] ?? '')) : '';

        $date = self::parseDate($get('date'));
        if ($date === null) {
            return 'fecha inválida: "' . mb_substr($get('date'), 0, 30) . '"';
        }
        $product = $get('product');
        if ($product === '') {
            return 'producto vacío';
        }
        if (mb_strlen($product) > 190) {
            return 'producto demasiado largo';
        }
        $units = self::parseNumber($get('units'));
        if ($units === null || $units <= 0 || $units > 1000000 || floor($units) != $units) {
            return 'unidades inválidas: "' . mb_substr($get('units'), 0, 30) . '" (debe ser un entero mayor a 0)';
        }
        $price = self::parseNumber($get('unit_price'));
        if ($price === null || $price < 0 || $price > 1000000000) {
            return 'precio inválido: "' . mb_substr($get('unit_price'), 0, 30) . '"';
        }
        return [
            'date'       => $date,
            'product'    => $product,
            'category'   => mb_substr($get('category') ?: 'Sin categoría', 0, 120),
            'region'     => mb_substr($get('region') ?: 'Sin región', 0, 120),
            'seller'     => mb_substr($get('seller') ?: 'Sin vendedor', 0, 120),
            'units'      => (int)$units,
            'unit_price' => round($price, 2),
        ];
    }

    /** Acepta AAAA-MM-DD, DD/MM/AAAA, DD-MM-AAAA y números de serie de Excel. */
    public static function parseDate(string $s): ?string
    {
        $s = trim($s);
        if ($s === '') {
            return null;
        }
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $s, $m)) {
            [$y, $mo, $d] = [(int)$m[1], (int)$m[2], (int)$m[3]];
        } elseif (preg_match('#^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})#', $s, $m)) {
            [$d, $mo, $y] = [(int)$m[1], (int)$m[2], (int)$m[3]];
        } elseif (preg_match('/^\d{5}(\.\d+)?$/', $s)) {
            // Serial de Excel (días desde 1899-12-30)
            $ts = strtotime('1899-12-30 +' . (int)floor((float)$s) . ' days');
            return $ts === false ? null : date('Y-m-d', $ts);
        } else {
            return null;
        }
        if ($y < 2000 || $y > 2100 || !checkdate($mo, $d, $y)) {
            return null;
        }
        return sprintf('%04d-%02d-%02d', $y, $mo, $d);
    }

    /** Acepta 1234.5, 1234,5, 1.234,50, 1,234.50, "$ 1.200". */
    public static function parseNumber(string $s): ?float
    {
        $s = trim(str_replace(["\xC2\xA0", ' ', '$'], '', $s));
        if ($s === '' || !preg_match('/^-?[\d.,]+$/', $s)) {
            return null;
        }
        $dot = strrpos($s, '.');
        $com = strrpos($s, ',');
        if ($dot !== false && $com !== false) {
            if ($com > $dot) { // 1.234,50
                $s = str_replace(',', '.', str_replace('.', '', $s));
            } else {          // 1,234.50
                $s = str_replace(',', '', $s);
            }
        } elseif ($com !== false) {
            $s = preg_match('/^-?\d{1,3}(,\d{3})+$/', $s) ? str_replace(',', '', $s) : str_replace(',', '.', $s);
        } elseif ($dot !== false && preg_match('/^-?\d{1,3}(\.\d{3})+$/', $s)) {
            $s = str_replace('.', '', $s);
        }
        return is_numeric($s) ? (float)$s : null;
    }
}
