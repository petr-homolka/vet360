<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class Router
{
    /** @var array<int, array{method: string, segments: array<int, string>, handler: callable}> */
    private array $routes = [];

    public function add(string $method, string $pattern, callable $handler): void
    {
        $segments = array_values(array_filter(explode('/', trim($pattern, '/')), static fn($s) => $s !== ''));
        $this->routes[] = [
            'method' => strtoupper($method),
            'segments' => $segments,
            'handler' => $handler,
        ];
    }

    public function dispatch(string $method, string $rawPath, PDO $pdo): void
    {
        $path = parse_url($rawPath, PHP_URL_PATH) ?: '/';
        $apiPos = strpos($path, '/api/v1');
        if ($apiPos !== false) {
            $path = substr($path, $apiPos);
        }
        $reqSegs = array_values(array_filter(explode('/', trim($path, '/')), static fn($s) => $s !== ''));
        $upper = strtoupper($method);

        foreach ($this->routes as $route) {
            if ($route['method'] !== $upper) {
                continue;
            }
            if (count($route['segments']) !== count($reqSegs)) {
                continue;
            }
            $params = [];
            $ok = true;
            foreach ($route['segments'] as $i => $pattern) {
                $actual = rawurldecode($reqSegs[$i]);
                if (str_starts_with($pattern, ':')) {
                    $params[substr($pattern, 1)] = $actual;
                } elseif ($pattern !== $actual) {
                    $ok = false;
                    break;
                }
            }
            if ($ok) {
                ($route['handler'])([
                    'pdo' => $pdo,
                    'params' => $params,
                    'query' => $_GET,
                    'body' => self::readJsonBody(),
                ]);
                return;
            }
        }

        self::json(404, ['error' => 'Koncový bod nebyl nalezen.']);
    }

    public static function sendCorsHeaders(): void
    {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        $allowed = Config::get('cors_origins', []);
        if (is_string($origin) && $origin !== '') {
            if (empty($allowed)) {
                // Allow same-origin by default; mirror localhost dev origins in non-production
                if (!Config::isProduction() && preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $origin)) {
                    header("Access-Control-Allow-Origin: {$origin}");
                }
            } elseif (in_array($origin, $allowed, true) || in_array('*', $allowed, true)) {
                header("Access-Control-Allow-Origin: {$origin}");
            }
        }
        header('Vary: Origin');
        header('Access-Control-Allow-Methods: GET, POST, PATCH, PUT, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization');
    }

    public static function json(int $status, array $payload): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0, private');
        header('Pragma: no-cache');
        header('Expires: 0');
        header('X-LiteSpeed-Cache-Control: no-cache');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function readJsonBody(): array
    {
        $raw = file_get_contents('php://input');
        if (!is_string($raw) || trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : [];
    }

    public static function nowIso(): string
    {
        return gmdate('Y-m-d\TH:i:s.000\Z');
    }

    public static function id(string $prefix): string
    {
        return $prefix . '_' . bin2hex(random_bytes(6));
    }

    public static function parseJson(mixed $raw, mixed $fallback = []): mixed
    {
        if (!is_string($raw) || trim($raw) === '') {
            return $fallback;
        }
        $decoded = json_decode($raw, true);
        return json_last_error() === JSON_ERROR_NONE ? $decoded : $fallback;
    }

    public static function getPracticeModules(PDO $pdo, string $practiceId): array
    {
        $flags = [
            'M01' => false,
            'M02' => false,
            'M03' => false,
            'M04' => false,
            'M05' => false,
            'M06' => false,
            'M07' => false,
            'M08' => false,
            'M09' => false,
            'M10' => false,
            'M11' => false,
            'M12' => false,
            'M13' => false,
        ];
        $stmt = $pdo->prepare('SELECT module_id, enabled FROM practice_modules WHERE practice_id = ?');
        $stmt->execute([$practiceId]);
        foreach ($stmt->fetchAll() as $row) {
            $id = (string)$row['module_id'];
            if (array_key_exists($id, $flags)) {
                $flags[$id] = ((int)$row['enabled']) === 1;
            }
        }
        return $flags;
    }

    public static function requireModule(PDO $pdo, string $practiceId, string $moduleId): void
    {
        $flags = self::getPracticeModules($pdo, $practiceId);
        if (empty($flags[$moduleId])) {
            self::json(403, ['error' => "Modul {$moduleId} není v této praxi aktivní."]);
        }
    }

    public static function writeAuditLog(
        PDO $pdo,
        string $practiceId,
        array $user,
        string $entityType,
        string $entityId,
        string $action,
        string $summary
    ): void {
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO audit_logs (id, practice_id, actor_user_id, actor_name, entity_type, entity_id, action, summary, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                self::id('aud'),
                $practiceId,
                $user['userId'],
                $user['fullName'],
                $entityType,
                $entityId,
                $action,
                $summary,
                self::nowIso(),
            ]);
        } catch (\Throwable) {
            // Do not fail business request if audit insert fails
        }
    }

    /**
     * Resolves the Gemini API key for a practice (BYOK first, then optional server fallback).
     */
    public static function resolvePracticeGeminiKey(PDO $pdo, string $practiceId): string
    {
        try {
            $stmt = $pdo->prepare('SELECT settings_json FROM practice_settings WHERE practice_id = ?');
            $stmt->execute([$practiceId]);
            $raw = $stmt->fetchColumn();
            if (is_string($raw) && $raw !== '') {
                $parsed = self::parseJson($raw, []);
                $ownKey = trim((string)($parsed['geminiApiKey'] ?? ''));
                if ($ownKey !== '') {
                    return $ownKey;
                }
            }
        } catch (\Throwable) {
            // fallback to server config
        }
        return trim((string)Config::get('gemini_api_key', ''));
    }

    public static function maskSecretKey(string $key): string
    {
        $k = trim($key);
        $len = strlen($k);
        if ($len <= 8) {
            return str_repeat('•', max(4, $len));
        }
        return substr($k, 0, 6) . '••••••' . substr($k, -4);
    }

    /**
     * Calls Google Gemini 2.5 Flash expecting a JSON object response.
     */
    public static function callGeminiJson(string $apiKey, string $prompt, int $timeoutSec = 20): ?array
    {
        if ($apiKey === '' || !function_exists('curl_init')) {
            return null;
        }
        $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' . rawurlencode($apiKey);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_TIMEOUT => $timeoutSec,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode([
                'contents' => [['role' => 'user', 'parts' => [['text' => $prompt]]]],
                'generationConfig' => [
                    'temperature' => 0.15,
                    'responseMimeType' => 'application/json',
                ],
            ], JSON_UNESCAPED_UNICODE),
            CURLOPT_SSL_VERIFYPEER => true,
        ]);
        $raw = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if (!is_string($raw) || $code < 200 || $code >= 300) {
            return null;
        }
        $outer = json_decode($raw, true);
        $text = $outer['candidates'][0]['content']['parts'][0]['text'] ?? null;
        if (!is_string($text) || trim($text) === '') {
            return null;
        }
        $text = trim(preg_replace('/^```(?:json)?\s*|\s*```$/m', '', $text) ?: $text);
        $parsed = json_decode($text, true);
        return is_array($parsed) ? $parsed : null;
    }

    /**
     * Calls Google Gemini 2.5 Flash expecting plain Czech text.
     */
    public static function callGeminiText(string $apiKey, string $prompt, int $timeoutSec = 20): ?string
    {
        if ($apiKey === '' || !function_exists('curl_init')) {
            return null;
        }
        $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' . rawurlencode($apiKey);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_TIMEOUT => $timeoutSec,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode([
                'contents' => [['role' => 'user', 'parts' => [['text' => $prompt]]]],
                'generationConfig' => ['temperature' => 0.25],
            ], JSON_UNESCAPED_UNICODE),
            CURLOPT_SSL_VERIFYPEER => true,
        ]);
        $raw = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if (!is_string($raw) || $code < 200 || $code >= 300) {
            return null;
        }
        $outer = json_decode($raw, true);
        $text = $outer['candidates'][0]['content']['parts'][0]['text'] ?? null;
        return is_string($text) && trim($text) !== '' ? trim($text) : null;
    }
}
