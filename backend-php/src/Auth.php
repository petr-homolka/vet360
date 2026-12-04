<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class Auth
{
    public static function authenticate(PDO $pdo): ?array
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
        if (!str_starts_with($header, 'Bearer ')) {
            return null;
        }
        $token = trim(substr($header, 7));
        if ($token === '') {
            return null;
        }

        $stmt = $pdo->prepare(
            'SELECT s.token, s.expires_at, u.id AS userId, u.practice_id AS practiceId,
                    u.client_id AS clientId, u.email, u.full_name AS fullName, u.role
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token = :token AND u.is_active = 1 AND s.expires_at > NOW(3)'
        );
        $stmt->execute(['token' => $token]);
        $row = $stmt->fetch();
        return $row ?: null;
    }
}
