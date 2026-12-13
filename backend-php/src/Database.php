<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class Database
{
    private static ?PDO $pdo = null;

    public static function connect(): PDO
    {
        if (self::$pdo !== null) {
            return self::$pdo;
        }
        $host = (string)Config::get('db_host', '127.0.0.1');
        $port = (int)Config::get('db_port', 3306);
        $name = (string)Config::get('db_name', 'vet360');
        $user = (string)Config::get('db_user', 'root');
        $pass = (string)Config::get('db_pass', '');

        $dsn = "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";
        self::$pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        return self::$pdo;
    }
}
