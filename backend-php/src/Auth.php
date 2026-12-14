<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class Auth
{
    public static function nowIso(): string
    {
        return gmdate('Y-m-d\TH:i:s.000\Z');
    }

    public static function verifyPassword(string $password, string $stored): bool
    {
        if (str_starts_with($stored, 'pbkdf2_sha256:')) {
            $parts = explode(':', $stored);
            if (count($parts) !== 4) {
                return false;
            }
            $iterations = max(1, (int)$parts[1]);
            $salt = $parts[2];
            $expected = $parts[3];
            if ($expected === '') {
                return false;
            }
            $derived = hash_pbkdf2('sha256', $password, $salt, $iterations, strlen($expected), false);
            return hash_equals($expected, $derived);
        }
        return password_verify($password, $stored);
    }

    public static function hashPassword(string $password): string
    {
        return password_hash($password, PASSWORD_BCRYPT);
    }

    public static function extractBearerToken(): ?string
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if ($header === '' && function_exists('apache_request_headers')) {
            $headers = apache_request_headers();
            if (is_array($headers)) {
                foreach ($headers as $k => $v) {
                    if (strtolower((string)$k) === 'authorization') {
                        $header = (string)$v;
                        break;
                    }
                }
            }
        }
        if (!str_starts_with($header, 'Bearer ')) {
            return null;
        }
        $token = trim(substr($header, 7));
        return $token !== '' ? $token : null;
    }

    public static function authenticate(PDO $pdo): ?array
    {
        $token = self::extractBearerToken();
        if ($token === null) {
            return null;
        }

        $stmt = $pdo->prepare(
            'SELECT s.token, s.expires_at, u.id AS userId, u.practice_id AS practiceId,
                    u.client_id AS clientId, u.email, u.full_name AS fullName, u.role
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token = ? AND u.is_active = 1 AND s.expires_at > ?'
        );
        $stmt->execute([$token, self::nowIso()]);
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        return [
            'token' => (string)$row['token'],
            'userId' => (string)$row['userId'],
            'practiceId' => (string)$row['practiceId'],
            'clientId' => $row['clientId'] !== null ? (string)$row['clientId'] : null,
            'email' => (string)$row['email'],
            'fullName' => (string)$row['fullName'],
            'role' => (string)$row['role'],
        ];
    }

    public static function requireAuth(PDO $pdo): array
    {
        $session = self::authenticate($pdo);
        if ($session === null) {
            Router::json(401, ['error' => 'Uživatel není přihlášen nebo relace vypršela.']);
        }
        return $session;
    }

    public static function requireStaff(PDO $pdo): array
    {
        $s = self::requireAuth($pdo);
        if ($s['role'] === 'client_portal') {
            Router::json(403, ['error' => 'Klientský portál nemá oprávnění k této operaci.']);
        }
        return $s;
    }

    public static function requireClinicalStaff(PDO $pdo): array
    {
        $s = self::requireAuth($pdo);
        if (!in_array($s['role'], ['superadmin', 'practice_admin', 'vet_admin', 'vet_doctor', 'assistant'], true)) {
            Router::json(403, ['error' => 'Nedostatečné oprávnění pro zápis klinických či provozních dat.']);
        }
        return $s;
    }

    public static function requireAdmin(PDO $pdo): array
    {
        $s = self::requireAuth($pdo);
        if (!in_array($s['role'], ['superadmin', 'practice_admin', 'vet_admin'], true)) {
            Router::json(403, ['error' => 'Tato operace je vyhrazena administrátorovi praxe.']);
        }
        return $s;
    }

    public static function clientIp(): string
    {
        return (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    }

    private static function normalizeRateKey(string $rateKey): string
    {
        return hash('sha256', $rateKey);
    }

    public static function checkLoginRateLimit(PDO $pdo, string $rateKey, int $maxFails = 25): ?int
    {
        try {
            $key = self::normalizeRateKey($rateKey);
            $nowMs = (int)round(microtime(true) * 1000);
            $stmt = $pdo->prepare('SELECT fail_count, reset_at FROM login_rate_limits WHERE rate_key = ?');
            $stmt->execute([$key]);
            $row = $stmt->fetch();
            if ($row && (int)$row['reset_at'] > $nowMs && (int)$row['fail_count'] >= $maxFails) {
                return max(1, (int)ceil(((int)$row['reset_at'] - $nowMs) / 1000));
            }
        } catch (\Throwable) {
            // Gracefully ignore if rate-limit table does not exist on minimal setups
        }
        return null;
    }

    public static function recordLoginFailure(PDO $pdo, string $rateKey, int $windowSec = 300): void
    {
        try {
            $key = self::normalizeRateKey($rateKey);
            $nowMs = (int)round(microtime(true) * 1000);
            $resetAt = $nowMs + ($windowSec * 1000);
            $stmt = $pdo->prepare('SELECT fail_count, reset_at FROM login_rate_limits WHERE rate_key = ?');
            $stmt->execute([$key]);
            $row = $stmt->fetch();
            if ($row && (int)$row['reset_at'] > $nowMs) {
                $upd = $pdo->prepare('UPDATE login_rate_limits SET fail_count = fail_count + 1 WHERE rate_key = ?');
                $upd->execute([$key]);
            } elseif ($row) {
                $upd = $pdo->prepare('UPDATE login_rate_limits SET fail_count = 1, reset_at = ? WHERE rate_key = ?');
                $upd->execute([$resetAt, $key]);
            } else {
                $ins = $pdo->prepare('INSERT INTO login_rate_limits (rate_key, fail_count, reset_at) VALUES (?, 1, ?)');
                $ins->execute([$key, $resetAt]);
            }
        } catch (\Throwable) {
            // Ignore
        }
    }

    public static function clearLoginRateLimit(PDO $pdo, string $rateKey): void
    {
        try {
            $stmt = $pdo->prepare('DELETE FROM login_rate_limits WHERE rate_key = ?');
            $stmt->execute([self::normalizeRateKey($rateKey)]);
        } catch (\Throwable) {
            // Ignore
        }
    }

    public static function signJwt(array $payload, string $secret): string
    {
        $header = self::b64Url(json_encode(['alg' => 'HS256', 'typ' => 'JWT']) ?: '{}');
        $body = self::b64Url(json_encode($payload) ?: '{}');
        $sig = self::b64Url(hash_hmac('sha256', "{$header}.{$body}", $secret, true));
        return "{$header}.{$body}.{$sig}";
    }

    public static function verifyJwt(string $jwt, string $secret): ?array
    {
        $parts = explode('.', $jwt);
        if (count($parts) !== 3 || $secret === '') {
            return null;
        }
        [$header, $body, $sig] = $parts;
        $expected = self::b64Url(hash_hmac('sha256', "{$header}.{$body}", $secret, true));
        if (!hash_equals($expected, $sig)) {
            return null;
        }
        $decoded = json_decode(self::b64UrlDecode($body), true);
        if (!is_array($decoded)) {
            return null;
        }
        if (isset($decoded['exp']) && (int)$decoded['exp'] < time()) {
            return null;
        }
        return $decoded;
    }

    private static function b64Url(string $raw): string
    {
        return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
    }

    private static function b64UrlDecode(string $encoded): string
    {
        $pad = strlen($encoded) % 4;
        if ($pad > 0) {
            $encoded .= str_repeat('=', 4 - $pad);
        }
        return base64_decode(strtr($encoded, '-_', '+/')) ?: '';
    }
}
