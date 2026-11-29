<?php
/**
 * Conexión PDO. Soporta MySQL y SQLite (modo demo sin instalar nada).
 * En SQLite la base se crea sola y carga los datos de ejemplo la primera vez.
 */

final class Database
{
    private static ?PDO $pdo = null;

    public static function pdo(array $config): PDO
    {
        if (self::$pdo !== null) {
            return self::$pdo;
        }
        $opts = [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ];

        if ($config['db_driver'] === 'mysql') {
            $m = $config['mysql'];
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s',
                $m['host'], $m['port'], $m['dbname'], $m['charset']);
            $opts[PDO::ATTR_EMULATE_PREPARES] = false;
            self::$pdo = new PDO($dsn, $m['user'], $m['pass'], $opts);
        } else {
            $path = $config['sqlite_path'];
            $isNew = !file_exists($path);
            if ($isNew && !is_dir(dirname($path))) {
                mkdir(dirname($path), 0775, true);
            }
            self::$pdo = new PDO('sqlite:' . $path, null, null, $opts);
            self::$pdo->exec('PRAGMA foreign_keys = ON');
            if ($isNew) {
                self::$pdo->exec(file_get_contents(__DIR__ . '/../sql/schema.sqlite.sql'));
                require_once __DIR__ . '/Importer.php';
                Importer::loadSample(self::$pdo, $config);
            }
        }
        return self::$pdo;
    }
}
