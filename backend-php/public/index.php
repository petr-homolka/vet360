<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/Auth.php';

use Vet360\Auth;
use Vet360\Database;

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PATCH, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';

function jsonResponse(int $status, array $payload): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

if ($method === 'GET' && $path === '/api/v1/health') {
    jsonResponse(200, ['ok' => true, 'service' => 'vet360-php-api', 'version' => '0.1.0']);
}

try {
    $pdo = Database::connect();
} catch (Throwable $e) {
    jsonResponse(500, ['error' => 'Nepodařilo se připojit k MySQL databázi.']);
}

if ($method === 'POST' && $path === '/api/v1/auth/login') {
    $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $password = (string)($body['password'] ?? '');

    $stmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(email) = :email AND is_active = 1');
    $stmt->execute(['email' => $email]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, $user['password_hash'])) {
        jsonResponse(401, ['error' => 'Neplatný e-mail nebo heslo.']);
    }

    $token = 'v360_' . bin2hex(random_bytes(24));
    $pdo->prepare(
        'INSERT INTO sessions (token, user_id, practice_id, device_label, created_at, expires_at)
         VALUES (:token, :uid, :pid, :dev, NOW(3), DATE_ADD(NOW(3), INTERVAL 30 DAY))'
    )->execute([
        'token' => $token,
        'uid' => $user['id'],
        'pid' => $user['practice_id'],
        'dev' => (string)($body['deviceLabel'] ?? 'web'),
    ]);

    jsonResponse(200, [
        'token' => $token,
        'user' => [
            'id' => $user['id'],
            'practiceId' => $user['practice_id'],
            'clientId' => $user['client_id'],
            'email' => $user['email'],
            'fullName' => $user['full_name'],
            'role' => $user['role'],
        ],
    ]);
}

$session = Auth::authenticate($pdo);
if (!$session) {
    jsonResponse(401, ['error' => 'Uživatel není přihlášen.']);
}

if ($method === 'GET' && $path === '/api/v1/clients') {
    $stmt = $pdo->prepare('SELECT * FROM clients WHERE practice_id = :pid AND is_active = 1 ORDER BY display_name');
    $stmt->execute(['pid' => $session['practiceId']]);
    jsonResponse(200, ['clients' => $stmt->fetchAll()]);
}

if ($method === 'GET' && $path === '/api/v1/patients') {
    if ($session['role'] === 'client_portal') {
        $stmt = $pdo->prepare('SELECT * FROM patients WHERE practice_id = :pid AND client_id = :cid AND is_active = 1');
        $stmt->execute(['pid' => $session['practiceId'], 'cid' => $session['clientId']]);
    } else {
        $stmt = $pdo->prepare('SELECT * FROM patients WHERE practice_id = :pid AND is_active = 1 ORDER BY name');
        $stmt->execute(['pid' => $session['practiceId']]);
    }
    jsonResponse(200, ['patients' => $stmt->fetchAll()]);
}

jsonResponse(404, ['error' => 'Koncový bod nebyl nalezen.']);
