<?php
declare(strict_types=1);

$srcBase = is_dir(__DIR__ . '/src') ? (__DIR__ . '/src') : (dirname(__DIR__) . '/src');

require_once $srcBase . '/Config.php';
require_once $srcBase . '/Database.php';
require_once $srcBase . '/Auth.php';
require_once $srcBase . '/Router.php';
require_once $srcBase . '/SmtpMailer.php';
require_once $srcBase . '/CoreController.php';
require_once $srcBase . '/M01Controller.php';
require_once $srcBase . '/M02Controller.php';
require_once $srcBase . '/M03Controller.php';
require_once $srcBase . '/M04Controller.php';
require_once $srcBase . '/M11Controller.php';

use Vet360\Config;
use Vet360\CoreController;
use Vet360\Database;
use Vet360\M01Controller;
use Vet360\M02Controller;
use Vet360\M03Controller;
use Vet360\M04Controller;
use Vet360\M11Controller;
use Vet360\Router;

Router::sendCorsHeaders();
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0, private');
header('X-LiteSpeed-Cache-Control: no-cache');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    $reqPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    if (str_ends_with($reqPath, '/api/v1/health')) {
        Router::json(200, ['ok' => true, 'service' => 'vet360-php-api', 'version' => '0.1.0']);
    }
}

try {
    $pdo = Database::connect();
} catch (\Throwable $e) {
    $msg = Config::isProduction()
        ? 'Nepodařilo se připojit k MySQL databázi. Zkontrolujte api/config.php.'
        : ('Chyba MySQL připojení: ' . $e->getMessage());
    Router::json(500, ['error' => $msg]);
}

$router = new Router();
CoreController::register($router);
M01Controller::register($router);
M02Controller::register($router);
M03Controller::register($router);
M04Controller::register($router);
M11Controller::register($router);

try {
    $router->dispatch(
        (string)($_SERVER['REQUEST_METHOD'] ?? 'GET'),
        (string)($_SERVER['REQUEST_URI'] ?? '/'),
        $pdo
    );
} catch (\Throwable $e) {
    $msg = Config::isProduction()
        ? 'Neočekávaná chyba serveru.'
        : ('Interní chyba: ' . $e->getMessage());
    Router::json(500, ['error' => $msg]);
}
