<?php
/** Respuestas JSON y filtros comunes. */

function json_out($data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $msg, int $code = 400, array $extra = []): void
{
    json_out(['error' => $msg] + $extra, $code);
}

/**
 * Arma el WHERE a partir de los filtros de la query string:
 * from, to (AAAA-MM-DD), region, category.
 * @return array{0:string,1:array}
 */
function filters_from_query(): array
{
    $where = [];
    $args = [];
    foreach (['from' => '>=', 'to' => '<='] as $key => $op) {
        $v = (string)($_GET[$key] ?? '');
        if ($v === '') {
            continue;
        }
        $dt = DateTime::createFromFormat('Y-m-d', $v);
        if (!$dt || $dt->format('Y-m-d') !== $v) {
            json_error("El filtro '$key' debe tener formato AAAA-MM-DD.", 422);
        }
        $where[] = "sold_on $op ?";
        $args[] = $v;
    }
    foreach (['region', 'category'] as $key) {
        $v = trim((string)($_GET[$key] ?? ''));
        if ($v !== '') {
            $where[] = "$key = ?";
            $args[] = $v;
        }
    }
    return [$where ? ' WHERE ' . implode(' AND ', $where) : '', $args];
}

function money_round($n): float
{
    return round((float)$n, 2);
}
