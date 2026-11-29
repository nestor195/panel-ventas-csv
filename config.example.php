<?php
/**
 * Configuración de la app.
 * Copiá este archivo a config.php y ajustá los valores.
 */

return [
    'timezone' => 'America/Argentina/Cordoba',

    // 'sqlite' = modo demo (cero instalación, se crea solo en data/ventas.sqlite)
    // 'mysql'  = usa el esquema de sql/schema.mysql.sql
    'db_driver' => 'sqlite',

    'mysql' => [
        'host'    => '127.0.0.1',
        'port'    => 3306,
        'dbname'  => 'panelventas',
        'user'    => 'root',
        'pass'    => '',
        'charset' => 'utf8mb4',
    ],

    'sqlite_path' => getenv('PV_SQLITE_PATH') ?: __DIR__ . '/data/ventas.sqlite',

    // Límites de importación
    'max_upload_bytes' => 5 * 1024 * 1024,
    'max_rows'         => 50000,
];
