<?php
declare(strict_types=1);

namespace Vet360;

final class Config
{
    private static ?array $cache = null;

    public static function all(): array
    {
        if (self::$cache !== null) {
            return self::$cache;
        }

        $candidates = [
            dirname(__DIR__) . '/config.php',
            __DIR__ . '/config.php',
            dirname(__DIR__, 2) . '/config.php',
        ];

        $fileCfg = [];
        foreach ($candidates as $path) {
            if (is_file($path)) {
                $loaded = require $path;
                if (is_array($loaded)) {
                    $fileCfg = $loaded;
                }
                break;
            }
        }

        self::$cache = [
            'db_host' => (string)(getenv('DB_HOST') ?: ($fileCfg['db_host'] ?? '127.0.0.1')),
            'db_port' => (int)(getenv('DB_PORT') ?: ($fileCfg['db_port'] ?? 3306)),
            'db_name' => (string)(getenv('DB_NAME') ?: ($fileCfg['db_name'] ?? 'vet360')),
            'db_user' => (string)(getenv('DB_USER') ?: ($fileCfg['db_user'] ?? 'root')),
            'db_pass' => (string)(getenv('DB_PASS') !== false ? getenv('DB_PASS') : ($fileCfg['db_pass'] ?? '')),
            'jwt_secret' => (string)(getenv('VET360_JWT_SECRET') ?: ($fileCfg['jwt_secret'] ?? '')),
            'app_env' => (string)(getenv('APP_ENV') ?: ($fileCfg['app_env'] ?? 'production')),
            'cors_origins' => is_array($fileCfg['cors_origins'] ?? null) ? $fileCfg['cors_origins'] : [],
            'uploads_dir' => (string)($fileCfg['uploads_dir'] ?? (dirname(__DIR__) . '/uploads')),
            'gemini_api_key' => (string)(getenv('GEMINI_API_KEY') ?: ($fileCfg['gemini_api_key'] ?? '')),
        ];

        return self::$cache;
    }

    public static function get(string $key, mixed $default = null): mixed
    {
        $all = self::all();
        return $all[$key] ?? $default;
    }

    public static function isProduction(): bool
    {
        return strtolower((string)self::get('app_env', 'production')) === 'production';
    }
}
