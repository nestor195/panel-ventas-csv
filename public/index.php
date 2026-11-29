<?php
/**
 * Front controller: API REST + estáticos.
 * Correr con: php -S localhost:8000 -t public public/index.php
 */

declare(strict_types=1);

$config = file_exists(__DIR__ . '/../config.php')
    ? require __DIR__ . '/../config.php'
    : require __DIR__ . '/../config.example.php';

date_default_timezone_set($config['timezone']);

require __DIR__ . '/../src/Database.php';
require __DIR__ . '/../src/helpers.php';
require __DIR__ . '/../src/Importer.php';
require __DIR__ . '/../src/Exporter.php';
require __DIR__ . '/../src/api.php';

$path   = rtrim(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), '/') ?: '/';
$method = $_SERVER['REQUEST_METHOD'];

if (!str_starts_with($path, '/api') && $path !== '/' && file_exists(__DIR__ . $path)) {
    return false;
}
if ($path === '/') {
    header('Content-Type: text/html; charset=utf-8');
    readfile(__DIR__ . '/index.html');
    exit;
}

try {
    $pdo = Database::pdo($config);
    switch (true) {
        case $method === 'GET' && $path === '/api/filters':
            api_filters($pdo);
        case $method === 'GET' && $path === '/api/summary':
            api_summary($pdo);
        case $method === 'GET' && $path === '/api/sales':
            api_sales($pdo);
        case $method === 'GET' && $path === '/api/imports':
            api_imports($pdo);
        case $method === 'GET' && $path === '/api/export':
            api_export($pdo);
        case $method === 'POST' && $path === '/api/import':
            api_import($pdo, $config);
        case $method === 'POST' && $path === '/api/reset':
            api_reset($pdo, $config);
    }
    json_error('Endpoint no encontrado.', 404);
} catch (PDOException $e) {
    json_error('Error de base de datos.', 500);
}
