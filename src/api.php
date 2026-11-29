<?php
/** Handlers de la API. */

const REVENUE = 'SUM(units * unit_price)';

function api_filters(PDO $pdo): void
{
    $range = $pdo->query('SELECT MIN(sold_on) AS min, MAX(sold_on) AS max, COUNT(*) AS n FROM sales')->fetch();
    json_out([
        'rows'       => (int)$range['n'],
        'date_min'   => $range['min'],
        'date_max'   => $range['max'],
        'regions'    => $pdo->query('SELECT DISTINCT region FROM sales ORDER BY region')->fetchAll(PDO::FETCH_COLUMN),
        'categories' => $pdo->query('SELECT DISTINCT category FROM sales ORDER BY category')->fetchAll(PDO::FETCH_COLUMN),
    ]);
}

/** Calcula todo el resumen (se usa en el panel y en el reporte exportado). */
function build_summary(PDO $pdo, string $where, array $args): array
{
    $q = function (string $sql) use ($pdo, $args) {
        $st = $pdo->prepare($sql);
        $st->execute($args);
        return $st->fetchAll();
    };
    $t = $q('SELECT COUNT(*) AS orders, COALESCE(SUM(units),0) AS units, COALESCE(' . REVENUE . ',0) AS revenue FROM sales' . $where)[0];
    $revenue = money_round($t['revenue']);
    $orders = (int)$t['orders'];

    $group = function (string $col, int $limit = 0) use ($q, $where) {
        $sql = "SELECT $col AS name, COUNT(*) AS orders, SUM(units) AS units, " . REVENUE . " AS revenue
                  FROM sales$where GROUP BY $col ORDER BY revenue DESC" . ($limit ? " LIMIT $limit" : '');
        return array_map(fn($r) => [
            'name' => $r['name'], 'orders' => (int)$r['orders'], 'units' => (int)$r['units'], 'revenue' => money_round($r['revenue']),
        ], $q($sql));
    };
    $byMonth = array_map(fn($r) => [
        'month' => $r['month'], 'orders' => (int)$r['orders'], 'units' => (int)$r['units'], 'revenue' => money_round($r['revenue']),
    ], $q("SELECT month, COUNT(*) AS orders, SUM(units) AS units, " . REVENUE . " AS revenue FROM sales$where GROUP BY month ORDER BY month"));

    return [
        'orders'       => $orders,
        'units'        => (int)$t['units'],
        'revenue'      => $revenue,
        'avg_ticket'   => $orders ? money_round($revenue / $orders) : 0,
        'by_month'     => $byMonth,
        'by_category'  => $group('category'),
        'by_region'    => $group('region'),
        'top_products' => $group('product', 8),
        'top_sellers'  => $group('seller', 5),
    ];
}

function api_summary(PDO $pdo): void
{
    [$where, $args] = filters_from_query();
    json_out(build_summary($pdo, $where, $args));
}

function api_sales(PDO $pdo): void
{
    [$where, $args] = filters_from_query();
    $per = min(100, max(1, (int)($_GET['per'] ?? 25)));
    $page = max(1, (int)($_GET['page'] ?? 1));

    $st = $pdo->prepare('SELECT COUNT(*) FROM sales' . $where);
    $st->execute($args);
    $total = (int)$st->fetchColumn();

    $st = $pdo->prepare("SELECT id, sold_on, product, category, region, seller, units, unit_price, units * unit_price AS total
                           FROM sales$where ORDER BY sold_on DESC, id DESC LIMIT $per OFFSET " . (($page - 1) * $per));
    $st->execute($args);
    $rows = array_map(fn($r) => [
        'id' => (int)$r['id'], 'sold_on' => $r['sold_on'], 'product' => $r['product'], 'category' => $r['category'],
        'region' => $r['region'], 'seller' => $r['seller'], 'units' => (int)$r['units'],
        'unit_price' => money_round($r['unit_price']), 'total' => money_round($r['total']),
    ], $st->fetchAll());

    json_out(['rows' => $rows, 'total' => $total, 'page' => $page, 'pages' => max(1, (int)ceil($total / $per))]);
}

function api_imports(PDO $pdo): void
{
    $rows = $pdo->query('SELECT id, filename, format, rows_read, rows_ok, rows_skipped, created_at FROM imports ORDER BY id DESC LIMIT 10')->fetchAll();
    json_out(['imports' => $rows]);
}

function api_import(PDO $pdo, array $config): void
{
    if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
        json_error('Adjuntá un archivo en el campo "file".', 422);
    }
    $f = $_FILES['file'];
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE || $f['size'] > $config['max_upload_bytes']) {
        json_error('El archivo supera el máximo de ' . round($config['max_upload_bytes'] / 1048576) . ' MB.', 413);
    }
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        json_error('No se pudo recibir el archivo.', 400);
    }
    try {
        $res = Importer::import($pdo, $config, $f['tmp_name'], (string)$f['name']);
    } catch (InvalidArgumentException $e) {
        json_error($e->getMessage(), 422);
    }
    json_out($res, 201);
}

function api_reset(PDO $pdo, array $config): void
{
    $load = (string)($_GET['sample'] ?? '') === '1';
    $pdo->exec('DELETE FROM sales');
    $pdo->exec('DELETE FROM imports');
    $res = $load ? Importer::loadSample($pdo, $config) : null;
    json_out(['ok' => true, 'sample' => $res ? $res['rows_ok'] : 0]);
}

function api_export(PDO $pdo): void
{
    [$where, $args] = filters_from_query();
    $format = (string)($_GET['format'] ?? 'csv');
    $report = (string)($_GET['report'] ?? 'detail');
    if (!in_array($format, ['csv', 'xlsx'], true) || !in_array($report, ['detail', 'summary'], true)) {
        json_error('Parámetros de exportación inválidos.', 422);
    }
    $stamp = date('Ymd');

    if ($report === 'detail') {
        $st = $pdo->prepare("SELECT sold_on, product, category, region, seller, units, unit_price FROM sales$where ORDER BY sold_on, id");
        $st->execute($args);
        $rows = [['Fecha', 'Producto', 'Categoría', 'Región', 'Vendedor', 'Unidades', 'Precio unitario', 'Total']];
        foreach ($st->fetchAll() as $r) {
            $price = money_round($r['unit_price']);
            $rows[] = [$r['sold_on'], $r['product'], $r['category'], $r['region'], $r['seller'], (int)$r['units'], $price, money_round($r['units'] * $price)];
        }
        $name = "ventas-detalle-$stamp.$format";
        $sheet = 'Ventas';
    } else {
        $s = build_summary($pdo, $where, $args);
        $rows = [['Resumen de ventas'], ['Ventas (operaciones)', $s['orders']], ['Unidades', $s['units']],
            ['Facturación', $s['revenue']], ['Ticket promedio', $s['avg_ticket']], []];
        $section = function (string $title, array $items, string $key) use (&$rows) {
            $rows[] = [$title];
            $rows[] = [$key, 'Operaciones', 'Unidades', 'Facturación'];
            foreach ($items as $i) {
                $rows[] = [$i[$key === 'Mes' ? 'month' : 'name'], $i['orders'], $i['units'], $i['revenue']];
            }
            $rows[] = [];
        };
        $section('Por mes', $s['by_month'], 'Mes');
        $section('Por categoría', $s['by_category'], 'Categoría');
        $section('Por región', $s['by_region'], 'Región');
        $section('Top productos', $s['top_products'], 'Producto');
        $section('Top vendedores', $s['top_sellers'], 'Vendedor');
        $name = "ventas-resumen-$stamp.$format";
        $sheet = 'Resumen';
    }
    $format === 'csv' ? Exporter::csv($rows, $name) : Exporter::xlsx($rows, $name, $sheet);
}
