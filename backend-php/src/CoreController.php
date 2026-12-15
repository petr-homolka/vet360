<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class CoreController
{
    public static function register(Router $router): void
    {
        $router->add('GET', '/api/v1/health', static function (): void {
            Router::json(200, ['ok' => true, 'service' => 'vet360-php-api', 'version' => '0.1.0']);
        });

        // Auth
        $router->add('POST', '/api/v1/auth/login', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $b = $ctx['body'];
            $email = strtolower(trim((string)($b['email'] ?? '')));
            $password = (string)($b['password'] ?? '');
            if ($email === '' || $password === '') {
                Router::json(400, ['error' => 'Zadejte e-mail a heslo.']);
            }

            $rateKey = Auth::clientIp() . ':' . $email;
            $retrySec = Auth::checkLoginRateLimit($pdo, $rateKey, 25);
            if ($retrySec !== null) {
                header('Retry-After: ' . $retrySec);
                Router::json(429, ['error' => "Příliš mnoho neúspěšných pokusů. Zkuste to znovu za {$retrySec} s."]);
            }

            $stmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(email) = ? AND is_active = 1 LIMIT 1');
            $stmt->execute([$email]);
            $user = $stmt->fetch();

            if (!$user || !Auth::verifyPassword($password, (string)$user['password_hash'])) {
                Auth::recordLoginFailure($pdo, $rateKey, 300);
                Router::json(401, ['error' => 'Neplatný e-mail nebo heslo.']);
            }

            Auth::clearLoginRateLimit($pdo, $rateKey);

            $token = 'v360_' . bin2hex(random_bytes(24));
            $now = Router::nowIso();
            $expires = gmdate('Y-m-d\TH:i:s.000\Z', time() + 30 * 86400);
            $pdo->prepare(
                'INSERT INTO sessions (token, user_id, practice_id, device_label, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
            )->execute([$token, $user['id'], $user['practice_id'], (string)($b['deviceLabel'] ?? 'web'), $now, $expires]);

            Router::writeAuditLog(
                $pdo,
                (string)$user['practice_id'],
                ['userId' => (string)$user['id'], 'fullName' => (string)$user['full_name']],
                'auth',
                (string)$user['id'],
                'LOGIN',
                'Přihlášení do systému (' . (string)($b['deviceLabel'] ?? 'web') . ')'
            );

            $pStmt = $pdo->prepare('SELECT * FROM practices WHERE id = ? LIMIT 1');
            $pStmt->execute([$user['practice_id']]);
            $practice = self::mapPractice($pStmt->fetch() ?: null);

            Router::json(200, [
                'token' => $token,
                'user' => [
                    'id' => (string)$user['id'],
                    'practiceId' => (string)$user['practice_id'],
                    'clientId' => $user['client_id'] !== null ? (string)$user['client_id'] : null,
                    'email' => (string)$user['email'],
                    'fullName' => (string)$user['full_name'],
                    'role' => (string)$user['role'],
                    'isActive' => ((int)$user['is_active']) === 1,
                    'createdAt' => (string)$user['created_at'],
                ],
                'practice' => $practice,
                'modules' => Router::getPracticeModules($pdo, (string)$user['practice_id']),
            ]);
        });

        $router->add('POST', '/api/v1/auth/forgot-password', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $email = strtolower(trim((string)($ctx['body']['email'] ?? '')));
            if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                Router::json(400, ['error' => 'Zadejte prosím platný e-mail.']);
            }

            $uStmt = $pdo->prepare('SELECT id, practice_id, full_name, email FROM users WHERE LOWER(email) = ? AND is_active = 1 LIMIT 1');
            $uStmt->execute([$email]);
            $user = $uStmt->fetch();

            if ($user) {
                $pdo->exec(
                    'CREATE TABLE IF NOT EXISTS password_resets (
                        token VARCHAR(128) PRIMARY KEY,
                        user_id VARCHAR(64) NOT NULL,
                        practice_id VARCHAR(64) NOT NULL,
                        expires_at VARCHAR(40) NOT NULL,
                        used_at VARCHAR(40) NULL,
                        created_at VARCHAR(40) NOT NULL
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
                );

                $token = bin2hex(random_bytes(24));
                $now = Router::nowIso();
                $expires = gmdate('Y-m-d\TH:i:s\Z', time() + 1800);
                $pdo->prepare(
                    'INSERT INTO password_resets (token, user_id, practice_id, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
                )->execute([$token, (string)$user['id'], (string)$user['practice_id'], $expires, $now]);

                $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'https';
                $host = preg_replace('/[^a-zA-Z0-9.:-]/', '', (string)($_SERVER['HTTP_HOST'] ?? 'vetivo.cz')) ?: 'vetivo.cz';
                $resetUrl = "{$scheme}://{$host}/?resetToken=" . rawurlencode($token);

                $cfg = SmtpMailer::resolveConfig($pdo, (string)$user['practice_id']);
                $esc = static fn(string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
                $bodyHtml = '<p>Dobrý den, <strong>' . $esc((string)$user['full_name']) . '</strong>,</p>'
                    . '<p>obdrželi jsme žádost o obnovení hesla k Vašemu účtu v systému Vetivo.</p>'
                    . '<p style="margin:24px 0;"><a href="' . $esc($resetUrl) . '" style="display:inline-block;padding:12px 22px;background:#6358de;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;">Nastavit nové heslo</a></p>'
                    . '<p style="font-size:13px;color:#696969;">Odkaz je platný 30 minut. Pokud jste o obnovení hesla nežádali, tento e-mail prosím ignorujte.</p>'
                    . '<p style="font-size:12px;color:#696969;word-break:break-all;">Pokud tlačítko nefunguje, zkopírujte tento odkaz do prohlížeče:<br>' . $esc($resetUrl) . '</p>';
                $html = SmtpMailer::wrapHtmlTemplate('Obnovení hesla do Vetivo', $bodyHtml, (string)$cfg['fromName']);
                $text = "Dobrý den, {$user['full_name']},\n\npro nastavení nového hesla do systému Vetivo otevřete tento odkaz (platný 30 minut):\n{$resetUrl}\n";
                SmtpMailer::send($cfg, (string)$user['email'], 'Obnovení hesla – Vetivo', $html, $text);
            }

            Router::json(200, [
                'ok' => true,
                'message' => 'Pokud účet s tímto e-mailem existuje, poslali jsme Vám odkaz pro nastavení nového hesla (platný 30 minut). Zkontrolujte prosím i složku Spam.',
            ]);
        });

        $router->add('POST', '/api/v1/auth/reset-password', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $token = trim((string)($ctx['body']['token'] ?? ''));
            $next = (string)($ctx['body']['newPassword'] ?? '');
            if ($token === '') {
                Router::json(400, ['error' => 'Chybí token pro obnovení hesla.']);
            }
            if (strlen($next) < 8) {
                Router::json(400, ['error' => 'Nové heslo musí mít alespoň 8 znaků.']);
            }

            try {
                $stmt = $pdo->prepare('SELECT * FROM password_resets WHERE token = ? LIMIT 1');
                $stmt->execute([$token]);
                $row = $stmt->fetch();
            } catch (\Throwable $e) {
                Router::json(400, ['error' => 'Odkaz pro obnovení hesla je neplatný nebo vypršel.']);
            }

            if (!$row || !empty($row['used_at']) || strtotime((string)$row['expires_at']) < time()) {
                Router::json(400, ['error' => 'Odkaz pro obnovení hesla je neplatný nebo již vypršel. Vyžádejte si prosím nový.']);
            }

            $now = Router::nowIso();
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([Auth::hashPassword($next), (string)$row['user_id']]);
            $pdo->prepare('UPDATE password_resets SET used_at = ? WHERE token = ?')->execute([$now, $token]);
            $pdo->prepare('DELETE FROM sessions WHERE user_id = ?')->execute([(string)$row['user_id']]);

            Router::json(200, ['ok' => true, 'message' => 'Heslo bylo úspěšně změněno. Nyní se můžete přihlásit.']);
        });

        $router->add('GET', '/api/v1/auth/me', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            $uStmt = $pdo->prepare('SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE id = ?');
            $uStmt->execute([$s['userId']]);
            $uRow = $uStmt->fetch();
            $pStmt = $pdo->prepare('SELECT * FROM practices WHERE id = ? LIMIT 1');
            $pStmt->execute([$s['practiceId']]);
            Router::json(200, [
                'user' => $uRow ? self::mapUser($uRow) : [
                    'id' => $s['userId'],
                    'practiceId' => $s['practiceId'],
                    'clientId' => $s['clientId'],
                    'email' => $s['email'],
                    'fullName' => $s['fullName'],
                    'role' => $s['role'],
                    'isActive' => true,
                    'createdAt' => Router::nowIso(),
                ],
                'practice' => self::mapPractice($pStmt->fetch() ?: null),
                'modules' => Router::getPracticeModules($pdo, $s['practiceId']),
            ]);
        });

        $router->add('POST', '/api/v1/auth/logout', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'auth', $s['userId'], 'LOGOUT', 'Odhlášení ze systému');
            $pdo->prepare('DELETE FROM sessions WHERE token = ?')->execute([$s['token']]);
            Router::json(200, ['ok' => true]);
        });

        $router->add('POST', '/api/v1/auth/revoke-all', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            $stmt = $pdo->prepare('DELETE FROM sessions WHERE user_id = ?');
            $stmt->execute([$s['userId']]);
            Router::json(200, ['ok' => true, 'revokedCount' => $stmt->rowCount()]);
        });

        $router->add('POST', '/api/v1/auth/change-password', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            $b = $ctx['body'];
            $cur = (string)($b['currentPassword'] ?? '');
            $next = (string)($b['newPassword'] ?? '');
            if (strlen($next) < 8) {
                Router::json(400, ['error' => 'Nové heslo musí mít alespoň 8 znaků.']);
            }
            $uStmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = ? AND is_active = 1');
            $uStmt->execute([$s['userId']]);
            $row = $uStmt->fetch();
            if (!$row || !Auth::verifyPassword($cur, (string)$row['password_hash'])) {
                Router::json(401, ['error' => 'Současné heslo nesouhlasí.']);
            }
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([Auth::hashPassword($next), $s['userId']]);
            Router::json(200, ['ok' => true]);
        });

        // Practice & Modules
        $router->add('GET', '/api/v1/practice', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            $stmt = $pdo->prepare('SELECT * FROM practices WHERE id = ?');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, ['practice' => self::mapPractice($stmt->fetch() ?: null)]);
        });

        $router->add('GET', '/api/v1/modules', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::json(200, ['modules' => Router::getPracticeModules($pdo, $s['practiceId'])]);
        });

        $router->add('PATCH', '/api/v1/modules', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $now = Router::nowIso();
            foreach (['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12', 'M13'] as $mod) {
                if (array_key_exists($mod, $ctx['body'])) {
                    $en = !empty($ctx['body'][$mod]) ? 1 : 0;
                    $pdo->prepare(
                        'INSERT INTO practice_modules (practice_id, module_id, enabled, updated_at)
                         VALUES (?, ?, ?, ?)
                         ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), updated_at = VALUES(updated_at)'
                    )->execute([$s['practiceId'], $mod, $en, $now]);
                }
            }
            Router::json(200, ['modules' => Router::getPracticeModules($pdo, $s['practiceId'])]);
        });

        // Settings & Profile
        $router->add('GET', '/api/v1/settings', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            $curUStmt = $pdo->prepare('SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE id = ?');
            $curUStmt->execute([$s['userId']]);
            $curUser = self::mapUser($curUStmt->fetch() ?: []);

            $pStmt = $pdo->prepare('SELECT * FROM practices WHERE id = ?');
            $pStmt->execute([$s['practiceId']]);
            $sStmt = $pdo->prepare('SELECT settings_json FROM practice_settings WHERE practice_id = ?');
            $sStmt->execute([$s['practiceId']]);
            $uStmt = $pdo->prepare('SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE practice_id = ? ORDER BY full_name');
            $uStmt->execute([$s['practiceId']]);
            $kStmt = $pdo->prepare('SELECT id, name, key_prefix, status, created_by, created_at, last_used_at FROM api_keys WHERE practice_id = ? ORDER BY created_at DESC');
            $kStmt->execute([$s['practiceId']]);
            $sessStmt = $pdo->prepare('SELECT token, device_label, created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20');
            $sessStmt->execute([$s['userId']]);
            $audStmt = $pdo->prepare('SELECT * FROM audit_logs WHERE practice_id = ? ORDER BY created_at DESC LIMIT 60');
            $audStmt->execute([$s['practiceId']]);
            $lStmt = $pdo->prepare('SELECT * FROM locations WHERE practice_id = ? AND is_active = 1 ORDER BY name');
            $lStmt->execute([$s['practiceId']]);

            $prefRow = $sStmt->fetch();
            $rawSettings = Router::parseJson($prefRow['settings_json'] ?? '{}', []);
            $ownGeminiKey = trim((string)($rawSettings['geminiApiKey'] ?? ''));
            $serverGeminiKey = trim((string)Config::get('gemini_api_key', ''));
            $hasSmtpPassword = trim((string)($rawSettings['smtpPassword'] ?? Config::get('smtp_password', ''))) !== '';
            unset($rawSettings['geminiApiKey'], $rawSettings['smtpPassword']);
            $settings = array_merge(self::defaultPracticeSettings(), $rawSettings);

            $geminiKeyStatus = [
                'configured' => $ownGeminiKey !== '' || $serverGeminiKey !== '',
                'source' => $ownGeminiKey !== '' ? 'practice' : ($serverGeminiKey !== '' ? 'server' : 'none'),
                'maskedKey' => $ownGeminiKey !== ''
                    ? Router::maskSecretKey($ownGeminiKey)
                    : ($serverGeminiKey !== '' ? Router::maskSecretKey($serverGeminiKey) : null),
            ];

            $smtpStatus = [
                'configured' => trim((string)($settings['smtpHost'] ?? '')) !== '' && trim((string)($settings['smtpLogin'] ?? '')) !== '' && $hasSmtpPassword,
                'hasPassword' => $hasSmtpPassword,
                'host' => (string)($settings['smtpHost'] ?? ''),
                'port' => (int)($settings['smtpPort'] ?? 587),
                'encryption' => (string)($settings['smtpEncryption'] ?? 'tls'),
                'fromEmail' => (string)($settings['smtpFromEmail'] ?? $settings['smtpLogin'] ?? ''),
            ];

            Router::json(200, [
                'user' => $curUser,
                'practice' => self::mapPractice($pStmt->fetch() ?: null),
                'settings' => $settings,
                'geminiKeyStatus' => $geminiKeyStatus,
                'smtpStatus' => $smtpStatus,
                'modules' => Router::getPracticeModules($pdo, $s['practiceId']),
                'users' => array_map([self::class, 'mapUser'], $uStmt->fetchAll()),
                'apiKeys' => array_map(static fn(array $k): array => [
                    'id' => (string)$k['id'],
                    'name' => (string)$k['name'],
                    'keyPrefix' => (string)$k['key_prefix'],
                    'status' => (string)$k['status'],
                    'createdBy' => (string)$k['created_by'],
                    'createdAt' => (string)$k['created_at'],
                    'lastUsedAt' => $k['last_used_at'],
                ], $kStmt->fetchAll()),
                'sessions' => array_map(static fn(array $ss): array => [
                    'tokenPrefix' => substr((string)$ss['token'], 0, 12) . '…',
                    'deviceLabel' => (string)($ss['device_label'] ?? 'web'),
                    'createdAt' => (string)$ss['created_at'],
                    'expiresAt' => (string)$ss['expires_at'],
                ], $sessStmt->fetchAll()),
                'auditLogs' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'actorUserId' => (string)$r['actor_user_id'],
                    'actorName' => (string)$r['actor_name'],
                    'entityType' => (string)$r['entity_type'],
                    'entityId' => (string)$r['entity_id'],
                    'action' => (string)$r['action'],
                    'summary' => (string)$r['summary'],
                    'createdAt' => (string)$r['created_at'],
                ], $audStmt->fetchAll()),
                'locations' => array_map(static fn(array $l): array => [
                    'id' => (string)$l['id'],
                    'practiceId' => (string)$l['practice_id'],
                    'name' => (string)$l['name'],
                    'type' => (string)$l['type'],
                    'address' => $l['address'],
                    'isActive' => ((int)$l['is_active']) === 1,
                ], $lStmt->fetchAll()),
            ]);
        });

        $router->add('PATCH', '/api/v1/settings/preferences', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $sStmt = $pdo->prepare('SELECT settings_json FROM practice_settings WHERE practice_id = ?');
            $sStmt->execute([$s['practiceId']]);
            $cur = array_merge(self::defaultPracticeSettings(), Router::parseJson($sStmt->fetchColumn() ?: '{}', []));
            $incoming = is_array($ctx['body']) ? $ctx['body'] : [];
            unset($incoming['geminiApiKey'], $incoming['smtpPassword']);
            $merged = array_merge($cur, $incoming);
            $now = Router::nowIso();
            $pdo->prepare(
                'INSERT INTO practice_settings (practice_id, settings_json, updated_at) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json), updated_at = VALUES(updated_at)'
            )->execute([$s['practiceId'], json_encode($merged, JSON_UNESCAPED_UNICODE), $now]);
            unset($merged['geminiApiKey'], $merged['smtpPassword']);
            Router::json(200, ['settings' => $merged]);
        });

        // Practice SMTP Configuration (Save)
        $router->add('POST', '/api/v1/settings/smtp', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $b = is_array($ctx['body']) ? $ctx['body'] : [];

            $sStmt = $pdo->prepare('SELECT settings_json FROM practice_settings WHERE practice_id = ?');
            $sStmt->execute([$s['practiceId']]);
            $cur = array_merge(self::defaultPracticeSettings(), Router::parseJson($sStmt->fetchColumn() ?: '{}', []));

            $host = trim((string)($b['smtpHost'] ?? $cur['smtpHost'] ?? ''));
            $port = (int)($b['smtpPort'] ?? $cur['smtpPort'] ?? 587);
            if ($port <= 0 || $port > 65535) {
                $port = 587;
            }
            $enc = strtolower(trim((string)($b['smtpEncryption'] ?? $cur['smtpEncryption'] ?? 'tls')));
            if (!in_array($enc, ['tls', 'ssl', 'none'], true)) {
                $enc = 'tls';
            }
            $login = trim((string)($b['smtpLogin'] ?? $cur['smtpLogin'] ?? ''));
            $fromName = trim((string)($b['smtpFromName'] ?? $cur['smtpFromName'] ?? 'Vetivo Ordinace'));
            $fromEmail = trim((string)($b['smtpFromEmail'] ?? $cur['smtpFromEmail'] ?? ''));
            if ($fromEmail !== '' && !filter_var($fromEmail, FILTER_VALIDATE_EMAIL)) {
                Router::json(400, ['error' => 'Zadejte platný e-mail odesílatele.']);
            }

            $cur['smtpHost'] = $host;
            $cur['smtpPort'] = $port;
            $cur['smtpEncryption'] = $enc;
            $cur['smtpLogin'] = $login;
            $cur['smtpFromName'] = $fromName !== '' ? $fromName : 'Vetivo Ordinace';
            $cur['smtpFromEmail'] = $fromEmail;

            if (!empty($b['clearPassword'])) {
                unset($cur['smtpPassword']);
            } elseif (isset($b['smtpPassword']) && (string)$b['smtpPassword'] !== '') {
                $cur['smtpPassword'] = (string)$b['smtpPassword'];
            }

            $pdo->prepare(
                'INSERT INTO practice_settings (practice_id, settings_json, updated_at) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json), updated_at = VALUES(updated_at)'
            )->execute([$s['practiceId'], json_encode($cur, JSON_UNESCAPED_UNICODE), Router::nowIso()]);

            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'settings', $s['practiceId'], 'UPDATE_SMTP', "Upraveno SMTP nastavení ({$host}:{$port}, {$enc})");

            $hasPass = trim((string)($cur['smtpPassword'] ?? Config::get('smtp_password', ''))) !== '';
            unset($cur['geminiApiKey'], $cur['smtpPassword']);
            Router::json(200, [
                'ok' => true,
                'settings' => $cur,
                'smtpStatus' => [
                    'configured' => $host !== '' && $login !== '' && $hasPass,
                    'hasPassword' => $hasPass,
                    'host' => $host,
                    'port' => $port,
                    'encryption' => $enc,
                    'fromEmail' => $fromEmail !== '' ? $fromEmail : $login,
                ],
            ]);
        });

        // Live SMTP Test Email
        $router->add('POST', '/api/v1/settings/smtp/test', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $b = is_array($ctx['body']) ? $ctx['body'] : [];
            $toEmail = trim((string)($b['toEmail'] ?? $s['email'] ?? ''));
            if ($toEmail === '' || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
                Router::json(400, ['ok' => false, 'error' => 'Zadejte platnou cílovou e-mailovou adresu pro test.']);
            }

            $cfg = SmtpMailer::resolveConfig($pdo, $s['practiceId'], $b);
            $esc = static fn(string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
            $modeLabel = ($cfg['host'] !== '' && $cfg['login'] !== '' && $cfg['password'] !== '')
                ? ("SMTP ({$cfg['host']}:{$cfg['port']}, " . strtoupper((string)$cfg['encryption']) . ')')
                : 'Výchozí serverová pošta (PHP mail)';
            $bodyHtml = '<p>Toto je testovací e-mail ze systému <strong>Vetivo</strong>.</p>'
                . '<p>Pokud tuto zprávu vidíte, ostré odesílání e-mailů (obnovení hesel, odesílání faktur a připomínek) je správně nastaveno a funkční.</p>'
                . '<table role="presentation" style="margin-top:16px;border-collapse:collapse;font-size:13px;color:#444;">'
                . '<tr><td style="padding:4px 12px 4px 0;color:#696969;">Přenos:</td><td><strong>' . $esc($modeLabel) . '</strong></td></tr>'
                . '<tr><td style="padding:4px 12px 4px 0;color:#696969;">Odesílatel:</td><td>' . $esc((string)$cfg['fromName'] . ' <' . (string)$cfg['fromEmail'] . '>') . '</td></tr>'
                . '<tr><td style="padding:4px 12px 4px 0;color:#696969;">Čas odeslání:</td><td>' . $esc(date('d. m. Y H:i:s')) . '</td></tr>'
                . '</table>';

            $html = SmtpMailer::wrapHtmlTemplate('Testovací e-mail z Vetivo', $bodyHtml, (string)$cfg['fromName']);
            $res = SmtpMailer::send($cfg, $toEmail, 'Testovací e-mail – Vetivo', $html);

            if (!$res['ok']) {
                Router::json(200, [
                    'ok' => false,
                    'transport' => $res['transport'],
                    'sentTo' => $toEmail,
                    'error' => $res['error'] ?? 'Odeslání testovacího e-mailu se nezdařilo.',
                ]);
            }

            Router::json(200, [
                'ok' => true,
                'transport' => $res['transport'],
                'sentTo' => $toEmail,
                'message' => $res['transport'] === 'smtp'
                    ? "Testovací e-mail byl úspěšně odeslán přes SMTP na adresu {$toEmail}."
                    : "Testovací e-mail byl odeslán přes serverovou poštu na adresu {$toEmail}. Pro spolehlivé doručování bez spamu doporučujeme vyplnit SMTP heslo.",
            ]);
        });

        // Practice BYOK Google Gemini API Key (Save / Remove)
        $router->add('POST', '/api/v1/settings/gemini-key', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $key = trim((string)($ctx['body']['apiKey'] ?? ''));

            $sStmt = $pdo->prepare('SELECT settings_json FROM practice_settings WHERE practice_id = ?');
            $sStmt->execute([$s['practiceId']]);
            $cur = Router::parseJson($sStmt->fetchColumn() ?: '{}', []);

            if ($key === '') {
                unset($cur['geminiApiKey']);
                $action = 'REMOVE_GEMINI_KEY';
                $summary = 'Odstraněn vlastní Google Gemini API klíč praxe';
            } else {
                if (strlen($key) < 20) {
                    Router::json(400, ['error' => 'Zadaný Google Gemini API klíč je příliš krátký.']);
                }
                $cur['geminiApiKey'] = $key;
                $action = 'SET_GEMINI_KEY';
                $summary = 'Uložen vlastní Google Gemini API klíč (' . Router::maskSecretKey($key) . ')';
            }

            $pdo->prepare(
                'INSERT INTO practice_settings (practice_id, settings_json, updated_at)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json), updated_at = VALUES(updated_at)'
            )->execute([$s['practiceId'], json_encode($cur, JSON_UNESCAPED_UNICODE), Router::nowIso()]);

            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'settings', $s['practiceId'], $action, $summary);

            $serverKey = trim((string)Config::get('gemini_api_key', ''));
            Router::json(200, [
                'ok' => true,
                'geminiKeyStatus' => [
                    'configured' => $key !== '' || $serverKey !== '',
                    'source' => $key !== '' ? 'practice' : ($serverKey !== '' ? 'server' : 'none'),
                    'maskedKey' => $key !== ''
                        ? Router::maskSecretKey($key)
                        : ($serverKey !== '' ? Router::maskSecretKey($serverKey) : null),
                ],
            ]);
        });

        // Live connectivity test for practice Google Gemini API Key
        $router->add('POST', '/api/v1/settings/gemini-key/test', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $candidate = trim((string)($ctx['body']['apiKey'] ?? ''));
            if ($candidate === '') {
                $candidate = Router::resolvePracticeGeminiKey($pdo, $s['practiceId']);
            }
            if ($candidate === '') {
                Router::json(400, ['ok' => false, 'error' => 'Zadejte nejprve Google Gemini API klíč.']);
            }
            if (!function_exists('curl_init')) {
                Router::json(500, ['ok' => false, 'error' => 'Server nepodporuje odchozí HTTPS požadavky (cURL).']);
            }

            $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' . rawurlencode($candidate);
            $payload = json_encode([
                'contents' => [['role' => 'user', 'parts' => [['text' => 'Odpověz pouze jedním slovem: OK']]]],
                'generationConfig' => ['maxOutputTokens' => 8, 'temperature' => 0],
            ]);

            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
                CURLOPT_POSTFIELDS => $payload,
                CURLOPT_TIMEOUT => 15,
            ]);
            $raw = curl_exec($ch);
            $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $curlErr = curl_error($ch);
            curl_close($ch);

            if (!is_string($raw) || $status < 200 || $status >= 300) {
                $decoded = is_string($raw) ? json_decode($raw, true) : null;
                $apiMsg = $decoded['error']['message'] ?? ($curlErr ?: "HTTP {$status}");
                Router::json(200, [
                    'ok' => false,
                    'error' => 'Google Gemini API vrátilo chybu: ' . (string)$apiMsg,
                ]);
            }

            Router::json(200, [
                'ok' => true,
                'model' => 'gemini-2.5-flash',
                'message' => 'Připojení k Google Gemini 2.5 Flash funguje bezchybně.',
            ]);
        });

        $router->add('PATCH', '/api/v1/settings/profile', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            $b = $ctx['body'];
            $fullName = trim((string)($b['fullName'] ?? $s['fullName']));
            if ($fullName === '') {
                Router::json(400, ['error' => 'Zadejte celé jméno.']);
            }
            $newEmail = isset($b['email']) && trim((string)$b['email']) !== ''
                ? strtolower(trim((string)$b['email']))
                : $s['email'];
            if ($newEmail !== strtolower($s['email'])) {
                $dupStmt = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ?');
                $dupStmt->execute([$newEmail, $s['userId']]);
                if ($dupStmt->fetch()) {
                    Router::json(409, ['error' => 'Tento e-mail již používá jiný uživatel.']);
                }
            }
            $pdo->prepare('UPDATE users SET full_name = ?, email = ? WHERE id = ?')->execute([$fullName, $newEmail, $s['userId']]);

            if (is_array($b['practice'] ?? null) && in_array($s['role'], ['superadmin', 'practice_admin', 'vet_admin'], true)) {
                $pr = $b['practice'];
                $pCurStmt = $pdo->prepare('SELECT * FROM practices WHERE id = ?');
                $pCurStmt->execute([$s['practiceId']]);
                $pCur = $pCurStmt->fetch();
                if ($pCur) {
                    $pdo->prepare(
                        'UPDATE practices SET name = ?, ico = ?, dic = ?, is_vat_payer = ?, iban = ?, phone = ?, email = ?, website = ?, street = ?, city = ?, zip = ?, country = ? WHERE id = ?'
                    )->execute([
                        trim((string)($pr['name'] ?? $pCur['name'])),
                        array_key_exists('ico', $pr) ? self::optStr($pr['ico']) : $pCur['ico'],
                        array_key_exists('dic', $pr) ? self::optStr($pr['dic']) : $pCur['dic'],
                        array_key_exists('isVatPayer', $pr) ? (!empty($pr['isVatPayer']) ? 1 : 0) : (int)$pCur['is_vat_payer'],
                        array_key_exists('iban', $pr) ? self::optStr($pr['iban']) : $pCur['iban'],
                        array_key_exists('phone', $pr) ? self::optStr($pr['phone']) : $pCur['phone'],
                        array_key_exists('email', $pr) ? self::optStr($pr['email']) : $pCur['email'],
                        array_key_exists('website', $pr) ? self::optStr($pr['website']) : $pCur['website'],
                        array_key_exists('street', $pr) ? self::optStr($pr['street']) : $pCur['street'],
                        array_key_exists('city', $pr) ? self::optStr($pr['city']) : $pCur['city'],
                        array_key_exists('zip', $pr) ? self::optStr($pr['zip']) : $pCur['zip'],
                        array_key_exists('country', $pr) ? self::optStr($pr['country']) : $pCur['country'],
                        $s['practiceId'],
                    ]);
                }
            }

            $uStmt = $pdo->prepare('SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE id = ?');
            $uStmt->execute([$s['userId']]);
            $pStmt = $pdo->prepare('SELECT * FROM practices WHERE id = ?');
            $pStmt->execute([$s['practiceId']]);
            Router::json(200, [
                'user' => self::mapUser($uStmt->fetch() ?: []),
                'practice' => self::mapPractice($pStmt->fetch() ?: null),
            ]);
        });

        $router->add('POST', '/api/v1/settings/users', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $b = $ctx['body'];
            $email = strtolower(trim((string)($b['email'] ?? '')));
            $fullName = trim((string)($b['fullName'] ?? ''));
            $role = (string)($b['role'] ?? 'assistant');
            $password = (string)($b['password'] ?? '');
            if ($email === '' || $fullName === '' || strlen($password) < 8) {
                Router::json(400, ['error' => 'Zadejte platný e-mail, jméno a heslo (min. 8 znaků).']);
            }
            if (!in_array($role, ['practice_admin', 'vet_doctor', 'vet_admin', 'assistant', 'accountant_readonly'], true)) {
                Router::json(400, ['error' => 'Neplatná uživatelská role.']);
            }
            $dupStmt = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ?');
            $dupStmt->execute([$email]);
            if ($dupStmt->fetch()) {
                Router::json(409, ['error' => 'Uživatel s tímto e-mailem již existuje.']);
            }
            $id = Router::id('usr');
            $now = Router::nowIso();
            $pdo->prepare('INSERT INTO users (id, practice_id, client_id, email, password_hash, full_name, role, is_active, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, 1, ?)')
                ->execute([$id, $s['practiceId'], $email, Auth::hashPassword($password), $fullName, $role, $now]);
            $uStmt = $pdo->prepare('SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE id = ?');
            $uStmt->execute([$id]);
            Router::json(201, ['user' => self::mapUser($uStmt->fetch() ?: [])]);
        });

        $router->add('DELETE', '/api/v1/settings/users/:id', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $targetId = (string)$ctx['params']['id'];
            if ($targetId === $s['userId']) {
                Router::json(400, ['error' => 'Nemůžete deaktivovat vlastní přihlášený účet.']);
            }
            $uStmt = $pdo->prepare('SELECT id, full_name FROM users WHERE id = ? AND practice_id = ?');
            $uStmt->execute([$targetId, $s['practiceId']]);
            $target = $uStmt->fetch();
            if (!$target) {
                Router::json(404, ['error' => 'Uživatel nebyl nalezen.']);
            }
            $pdo->prepare('UPDATE users SET is_active = 0 WHERE id = ? AND practice_id = ?')->execute([$targetId, $s['practiceId']]);
            $pdo->prepare('DELETE FROM sessions WHERE user_id = ?')->execute([$targetId]);
            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'user', $targetId, 'DEACTIVATE_USER', 'Deaktivován uživatel: ' . $target['full_name']);
            Router::json(200, ['ok' => true]);
        });

        $router->add('POST', '/api/v1/settings/users/:id/reset-password', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $targetId = (string)$ctx['params']['id'];
            $newPassword = (string)($ctx['body']['newPassword'] ?? '');
            if (strlen($newPassword) < 8) {
                Router::json(400, ['error' => 'Nové heslo musí mít alespoň 8 znaků.']);
            }
            $uStmt = $pdo->prepare('SELECT id, full_name, email FROM users WHERE id = ? AND practice_id = ?');
            $uStmt->execute([$targetId, $s['practiceId']]);
            $target = $uStmt->fetch();
            if (!$target) {
                Router::json(404, ['error' => 'Uživatel nebyl nalezen.']);
            }
            $hash = password_hash($newPassword, PASSWORD_DEFAULT);
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ? AND practice_id = ?')
                ->execute([$hash, $targetId, $s['practiceId']]);
            if ($targetId !== $s['userId']) {
                $pdo->prepare('DELETE FROM sessions WHERE user_id = ?')->execute([$targetId]);
            }
            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'user', $targetId, 'ADMIN_RESET_PASSWORD', 'Správce nastavil nové heslo: ' . $target['full_name']);
            Router::json(200, ['ok' => true]);
        });

        $router->add('POST', '/api/v1/settings/api-keys', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $name = trim((string)($ctx['body']['name'] ?? 'Integrace Vetivo'));
            $rawKey = 'v360_live_' . bin2hex(random_bytes(20));
            $prefix = substr($rawKey, 0, 14);
            $id = Router::id('key');
            $now = Router::nowIso();
            $pdo->prepare('INSERT INTO api_keys (id, practice_id, name, key_prefix, key_hash, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$id, $s['practiceId'], $name, $prefix, hash('sha256', $rawKey), 'active', $s['fullName'], $now]);
            Router::json(201, [
                'apiKey' => ['id' => $id, 'name' => $name, 'keyPrefix' => $prefix, 'status' => 'active', 'createdBy' => $s['fullName'], 'createdAt' => $now],
                'secretValue' => $rawKey,
                'plainTextKey' => $rawKey,
            ]);
        });

        $router->add('DELETE', '/api/v1/settings/api-keys/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $pdo->prepare('DELETE FROM api_keys WHERE id = ? AND practice_id = ?')->execute([(string)$ctx['params']['id'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        // Locations
        $router->add('GET', '/api/v1/locations', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            $stmt = $pdo->prepare('SELECT * FROM locations WHERE practice_id = ? AND is_active = 1 ORDER BY name');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, [
                'locations' => array_map(static fn(array $l): array => [
                    'id' => (string)$l['id'],
                    'practiceId' => (string)$l['practice_id'],
                    'name' => (string)$l['name'],
                    'type' => (string)$l['type'],
                    'address' => $l['address'],
                    'isActive' => ((int)$l['is_active']) === 1,
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('POST', '/api/v1/locations', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $b = $ctx['body'];
            $name = trim((string)($b['name'] ?? ''));
            if ($name === '') {
                Router::json(400, ['error' => 'Název provozovny / vozu je povinný.']);
            }
            $id = Router::id('loc');
            $type = mb_substr(trim((string)($b['type'] ?? 'clinic')), 0, 32);
            if ($type === '') {
                $type = 'clinic';
            }
            $addr = isset($b['address']) ? (string)$b['address'] : null;
            $pdo->prepare('INSERT INTO locations (id, practice_id, name, type, address, is_active) VALUES (?, ?, ?, ?, ?, 1)')
                ->execute([$id, $s['practiceId'], $name, $type, $addr]);
            Router::json(201, ['location' => ['id' => $id, 'practiceId' => $s['practiceId'], 'name' => $name, 'type' => $type, 'address' => $addr, 'isActive' => true]]);
        });

        $router->add('PATCH', '/api/v1/locations/:id', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $id = (string)$ctx['params']['id'];
            $stmt = $pdo->prepare('SELECT * FROM locations WHERE id = ? AND practice_id = ? AND is_active = 1');
            $stmt->execute([$id, $s['practiceId']]);
            $cur = $stmt->fetch();
            if (!$cur) {
                Router::json(404, ['error' => 'Provozovna nebyla nalezena.']);
            }
            $b = $ctx['body'];
            $name = array_key_exists('name', $b) ? trim((string)$b['name']) : (string)$cur['name'];
            $type = array_key_exists('type', $b) ? mb_substr(trim((string)$b['type']), 0, 32) : (string)$cur['type'];
            if ($name === '' || $type === '') {
                Router::json(400, ['error' => 'Zadejte platný název a typ pracoviště.']);
            }
            $addr = array_key_exists('address', $b) ? self::optStr($b['address']) : $cur['address'];
            $pdo->prepare('UPDATE locations SET name = ?, type = ?, address = ? WHERE id = ? AND practice_id = ?')
                ->execute([$name, $type, $addr, $id, $s['practiceId']]);
            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'location', $id, 'UPDATE_LOCATION', "Upravena provozovna / vůz: {$name} ({$type})");
            Router::json(200, ['location' => ['id' => $id, 'practiceId' => $s['practiceId'], 'name' => $name, 'type' => $type, 'address' => $addr, 'isActive' => true]]);
        });

        $router->add('DELETE', '/api/v1/locations/:id', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $id = (string)$ctx['params']['id'];
            $stmt = $pdo->prepare('SELECT id, name FROM locations WHERE id = ? AND practice_id = ? AND is_active = 1');
            $stmt->execute([$id, $s['practiceId']]);
            $cur = $stmt->fetch();
            if (!$cur) {
                Router::json(404, ['error' => 'Provozovna nebyla nalezena.']);
            }
            $cntStmt = $pdo->prepare('SELECT COUNT(*) FROM locations WHERE practice_id = ? AND is_active = 1');
            $cntStmt->execute([$s['practiceId']]);
            if ((int)$cntStmt->fetchColumn() <= 1) {
                Router::json(400, ['error' => 'Praxe musí mít alespoň jednu aktivní provozovnu nebo výjezdní vůz.']);
            }
            $pdo->prepare('UPDATE locations SET is_active = 0 WHERE id = ? AND practice_id = ?')->execute([$id, $s['practiceId']]);
            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'location', $id, 'DELETE_LOCATION', 'Odstraněna provozovna / vůz: ' . $cur['name']);
            Router::json(200, ['ok' => true]);
        });

        // ARES 2 Lookup (IČO -> Název, DIČ, adresa)
        $router->add('GET', '/api/v1/ares/:ico', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            Auth::requireClinicalStaff($pdo);
            $ico = preg_replace('/\D/', '', (string)($ctx['params']['ico'] ?? '')) ?: '';
            if (strlen($ico) !== 8) {
                Router::json(400, ['error' => 'Zadejte platné 8místné IČO.']);
            }
            $url = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/' . $ico;
            if (!function_exists('curl_init')) {
                Router::json(503, ['error' => 'PHP rozšíření cURL není na serveru aktivní.']);
            }
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 6,
                CURLOPT_CONNECTTIMEOUT => 4,
                CURLOPT_HTTPHEADER => ['Accept: application/json'],
                CURLOPT_SSL_VERIFYPEER => true,
            ]);
            $body = curl_exec($ch);
            $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);

            if (!is_string($body) || $code < 200 || $code >= 300) {
                Router::json($code === 404 ? 404 : 502, ['error' => 'Subjekt nebyl v registru ARES nalezen.']);
            }
            $data = json_decode($body, true);
            if (!is_array($data)) {
                Router::json(502, ['error' => 'Neplatná odpověď registru ARES.']);
            }
            $sidlo = is_array($data['sidlo'] ?? null) ? $data['sidlo'] : [];
            $street = trim((string)($sidlo['nazevUlice'] ?? $sidlo['nazevObce'] ?? ''));
            $cp = (string)($sidlo['cisloDomovni'] ?? '');
            $co = (string)($sidlo['cisloOrientacni'] ?? '');
            if ($cp !== '') {
                $street = trim($street . ' ' . $cp . ($co !== '' ? '/' . $co : ''));
            }
            Router::json(200, [
                'ico' => (string)($data['ico'] ?? $ico),
                'dic' => isset($data['dic']) ? (string)$data['dic'] : null,
                'displayName' => (string)($data['obchodniJmeno'] ?? ''),
                'billingAddress' => [
                    'street' => $street,
                    'city' => (string)($sidlo['nazevObce'] ?? ''),
                    'zip' => (string)($sidlo['psc'] ?? ''),
                    'country' => 'CZ',
                ],
                'legalForm' => (string)($data['pravniForma'] ?? ''),
            ]);
        });

        // Clients
        $router->add('GET', '/api/v1/clients', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            if ($s['role'] === 'client_portal') {
                $stmt = $pdo->prepare('SELECT * FROM clients WHERE practice_id = ? AND id = ? AND is_active = 1');
                $stmt->execute([$s['practiceId'], $s['clientId'] ?? '']);
            } else {
                $stmt = $pdo->prepare('SELECT * FROM clients WHERE practice_id = ? AND is_active = 1 ORDER BY display_name');
                $stmt->execute([$s['practiceId']]);
            }
            Router::json(200, ['clients' => array_map([self::class, 'mapClient'], $stmt->fetchAll())]);
        });

        $router->add('POST', '/api/v1/clients', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $b = $ctx['body'];
            $displayName = trim((string)($b['displayName'] ?? ''));
            $phone = trim((string)($b['phone'] ?? ''));
            if ($displayName === '' || $phone === '') {
                Router::json(400, ['error' => 'Jméno/název klienta a telefon jsou povinné.']);
            }
            $id = Router::id('cli');
            $now = Router::nowIso();
            $billing = $b['billingAddress'] ?? ['street' => '', 'city' => '', 'zip' => '', 'country' => 'CZ'];

            $pdo->prepare(
                'INSERT INTO clients (
                   id, practice_id, type, display_name, ico, dic, farm_number,
                   billing_address_json, field_address_json, gps_lat, gps_lng, arrival_note,
                   phone, phone_secondary, email, fax, data_box_id, website,
                   bank_account, preferred_payment_method, due_days, tags_json, contacts_json,
                   notes, is_active, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)'
            )->execute([
                $id,
                $s['practiceId'],
                (string)($b['type'] ?? 'person'),
                $displayName,
                self::optStr($b['ico'] ?? null),
                self::optStr($b['dic'] ?? null),
                self::optStr($b['farmNumber'] ?? null),
                json_encode($billing, JSON_UNESCAPED_UNICODE),
                isset($b['fieldAddress']) && is_array($b['fieldAddress']) ? json_encode($b['fieldAddress'], JSON_UNESCAPED_UNICODE) : null,
                isset($b['gpsLat']) && $b['gpsLat'] !== '' ? (float)$b['gpsLat'] : null,
                isset($b['gpsLng']) && $b['gpsLng'] !== '' ? (float)$b['gpsLng'] : null,
                self::optStr($b['arrivalNote'] ?? null),
                $phone,
                self::optStr($b['phoneSecondary'] ?? null),
                self::optStr($b['email'] ?? null),
                self::optStr($b['fax'] ?? null),
                self::optStr($b['dataBoxId'] ?? null),
                self::optStr($b['website'] ?? null),
                self::optStr($b['bankAccount'] ?? null),
                self::optStr($b['preferredPaymentMethod'] ?? null),
                isset($b['dueDays']) && $b['dueDays'] !== null && $b['dueDays'] !== '' ? (int)$b['dueDays'] : null,
                json_encode(is_array($b['tags'] ?? null) ? array_values($b['tags']) : [], JSON_UNESCAPED_UNICODE),
                json_encode(is_array($b['contactPersons'] ?? null) ? $b['contactPersons'] : [], JSON_UNESCAPED_UNICODE),
                self::optStr($b['notes'] ?? null),
                $now,
                $now,
            ]);

            $stmt = $pdo->prepare('SELECT * FROM clients WHERE id = ?');
            $stmt->execute([$id]);
            Router::json(201, ['client' => self::mapClient($stmt->fetch())]);
        });

        $router->add('PATCH', '/api/v1/clients/:id', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $id = (string)$ctx['params']['id'];
            $curStmt = $pdo->prepare('SELECT * FROM clients WHERE id = ? AND practice_id = ? AND is_active = 1');
            $curStmt->execute([$id, $s['practiceId']]);
            $cur = $curStmt->fetch();
            if (!$cur) {
                Router::json(404, ['error' => 'Klient nebyl nalezen.']);
            }
            $b = $ctx['body'];
            $now = Router::nowIso();

            $pdo->prepare(
                'UPDATE clients SET
                   type = ?, display_name = ?, ico = ?, dic = ?, farm_number = ?,
                   billing_address_json = ?, field_address_json = ?, gps_lat = ?, gps_lng = ?, arrival_note = ?,
                   phone = ?, phone_secondary = ?, email = ?, fax = ?, data_box_id = ?, website = ?,
                   bank_account = ?, preferred_payment_method = ?, due_days = ?,
                   tags_json = ?, contacts_json = ?, notes = ?, updated_at = ?
                 WHERE id = ? AND practice_id = ?'
            )->execute([
                (string)($b['type'] ?? $cur['type']),
                trim((string)($b['displayName'] ?? $cur['display_name'])),
                array_key_exists('ico', $b) ? self::optStr($b['ico']) : $cur['ico'],
                array_key_exists('dic', $b) ? self::optStr($b['dic']) : $cur['dic'],
                array_key_exists('farmNumber', $b) ? self::optStr($b['farmNumber']) : $cur['farm_number'],
                isset($b['billingAddress']) ? json_encode($b['billingAddress'], JSON_UNESCAPED_UNICODE) : $cur['billing_address_json'],
                array_key_exists('fieldAddress', $b) ? ($b['fieldAddress'] ? json_encode($b['fieldAddress'], JSON_UNESCAPED_UNICODE) : null) : $cur['field_address_json'],
                array_key_exists('gpsLat', $b) ? ($b['gpsLat'] !== null ? (float)$b['gpsLat'] : null) : $cur['gps_lat'],
                array_key_exists('gpsLng', $b) ? ($b['gpsLng'] !== null ? (float)$b['gpsLng'] : null) : $cur['gps_lng'],
                array_key_exists('arrivalNote', $b) ? self::optStr($b['arrivalNote']) : $cur['arrival_note'],
                trim((string)($b['phone'] ?? $cur['phone'])),
                array_key_exists('phoneSecondary', $b) ? self::optStr($b['phoneSecondary']) : $cur['phone_secondary'],
                array_key_exists('email', $b) ? self::optStr($b['email']) : $cur['email'],
                array_key_exists('fax', $b) ? self::optStr($b['fax']) : $cur['fax'],
                array_key_exists('dataBoxId', $b) ? self::optStr($b['dataBoxId']) : $cur['data_box_id'],
                array_key_exists('website', $b) ? self::optStr($b['website']) : $cur['website'],
                array_key_exists('bankAccount', $b) ? self::optStr($b['bankAccount']) : $cur['bank_account'],
                array_key_exists('preferredPaymentMethod', $b) ? self::optStr($b['preferredPaymentMethod']) : $cur['preferred_payment_method'],
                array_key_exists('dueDays', $b) ? ($b['dueDays'] !== null ? (int)$b['dueDays'] : null) : $cur['due_days'],
                array_key_exists('tags', $b) ? json_encode(array_values((array)$b['tags']), JSON_UNESCAPED_UNICODE) : $cur['tags_json'],
                array_key_exists('contactPersons', $b) ? json_encode(array_values((array)$b['contactPersons']), JSON_UNESCAPED_UNICODE) : $cur['contacts_json'],
                array_key_exists('notes', $b) ? self::optStr($b['notes']) : $cur['notes'],
                $now,
                $id,
                $s['practiceId'],
            ]);

            $curStmt->execute([$id, $s['practiceId']]);
            Router::json(200, ['client' => self::mapClient($curStmt->fetch())]);
        });

        // Patients
        $router->add('GET', '/api/v1/patients', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            if ($s['role'] === 'client_portal') {
                $stmt = $pdo->prepare('SELECT * FROM patients WHERE practice_id = ? AND client_id = ? AND is_active = 1 ORDER BY name');
                $stmt->execute([$s['practiceId'], $s['clientId'] ?? '']);
            } else {
                $stmt = $pdo->prepare('SELECT * FROM patients WHERE practice_id = ? AND is_active = 1 ORDER BY name');
                $stmt->execute([$s['practiceId']]);
            }
            Router::json(200, ['patients' => array_map([self::class, 'mapPatient'], $stmt->fetchAll())]);
        });

        $router->add('GET', '/api/v1/patients/by-uid/:uid', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            $uid = strtoupper(trim((string)($ctx['params']['uid'] ?? '')));
            $stmt = $pdo->prepare('SELECT * FROM patients WHERE practice_id = ? AND UPPER(uid) = ? AND is_active = 1 LIMIT 1');
            $stmt->execute([$s['practiceId'], $uid]);
            $row = $stmt->fetch();
            if (!$row || ($s['role'] === 'client_portal' && $row['client_id'] !== $s['clientId'])) {
                Router::json(404, ['error' => 'Pacient s tímto QR / UID nebyl nalezen.']);
            }
            Router::json(200, ['patient' => self::mapPatient($row)]);
        });

        $router->add('POST', '/api/v1/patients', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            if ($s['role'] === 'accountant_readonly') {
                Router::json(403, ['error' => 'Účetní role je pouze pro čtení.']);
            }
            $b = $ctx['body'];
            $name = trim((string)($b['name'] ?? ''));
            $clientId = $s['role'] === 'client_portal' ? (string)($s['clientId'] ?? '') : trim((string)($b['clientId'] ?? ''));
            $speciesCode = strtoupper(trim((string)($b['speciesCode'] ?? 'PES')));
            $speciesName = trim((string)($b['speciesName'] ?? 'Pes domácí'));
            if ($name === '' || $clientId === '') {
                Router::json(400, ['error' => 'Jméno pacienta a majitel jsou povinné.']);
            }

            $cStmt = $pdo->prepare('SELECT id, display_name FROM clients WHERE id = ? AND practice_id = ? AND is_active = 1');
            $cStmt->execute([$clientId, $s['practiceId']]);
            $client = $cStmt->fetch();
            if (!$client) {
                Router::json(404, ['error' => 'Zvolený majitel neexistuje.']);
            }

            $id = Router::id('pat');
            $now = Router::nowIso();
            $uid = sprintf('VET-%s-%d-%06d', $speciesCode ?: 'ZVI', (int)gmdate('Y'), random_int(100000, 999999));
            $qrPayload = 'https://vet360.cz/p/' . $uid;

            $pdo->prepare(
                'INSERT INTO patients (
                   id, practice_id, uid, qr_payload_url, client_id, name, category,
                   is_food_producing, equine_passport_status, species_code, species_name,
                   latin_name, family_name, itis_tsn, breed, sex, birth_date,
                   is_birth_date_approx, is_group, animal_count, group_or_location_tag,
                   external_ids_json, clinical_alerts_json, tags_json, husbandry_notes,
                   wildlife_origin_note, wildlife_outcome, owner_history_json, custom_tabs_json,
                   is_active, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)'
            )->execute([
                $id,
                $s['practiceId'],
                $uid,
                $qrPayload,
                $clientId,
                $name,
                (string)($b['category'] ?? 'COMPANION'),
                !empty($b['isFoodProducing']) ? 1 : 0,
                (string)($b['equinePassportStatus'] ?? 'NOT_APPLICABLE'),
                $speciesCode,
                $speciesName,
                self::optStr($b['latinName'] ?? null),
                self::optStr($b['familyName'] ?? null),
                self::optStr($b['itisTsn'] ?? null),
                self::optStr($b['breed'] ?? null),
                (string)($b['sex'] ?? 'UNKNOWN'),
                self::optStr($b['birthDate'] ?? null),
                !empty($b['isBirthDateApprox']) ? 1 : 0,
                !empty($b['isGroup']) ? 1 : 0,
                max(1, (int)($b['animalCount'] ?? 1)),
                self::optStr($b['groupOrLocationTag'] ?? null),
                json_encode(is_array($b['externalIds'] ?? null) ? $b['externalIds'] : [], JSON_UNESCAPED_UNICODE),
                json_encode(is_array($b['clinicalAlerts'] ?? null) ? $b['clinicalAlerts'] : [], JSON_UNESCAPED_UNICODE),
                json_encode(is_array($b['tags'] ?? null) ? $b['tags'] : [], JSON_UNESCAPED_UNICODE),
                self::optStr($b['husbandryNotes'] ?? null),
                self::optStr($b['wildlifeOriginNote'] ?? null),
                self::optStr($b['wildlifeOutcome'] ?? null),
                json_encode([['clientId' => $clientId, 'clientName' => $client['display_name'], 'fromDate' => substr($now, 0, 10)]], JSON_UNESCAPED_UNICODE),
                json_encode(is_array($b['customTabs'] ?? null) ? $b['customTabs'] : [], JSON_UNESCAPED_UNICODE),
                $now,
                $now,
            ]);

            $pStmt = $pdo->prepare('SELECT * FROM patients WHERE id = ?');
            $pStmt->execute([$id]);
            Router::json(201, ['patient' => self::mapPatient($pStmt->fetch())]);
        });

        $router->add('PATCH', '/api/v1/patients/:id', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $id = (string)$ctx['params']['id'];
            $curStmt = $pdo->prepare('SELECT * FROM patients WHERE id = ? AND practice_id = ? AND is_active = 1');
            $curStmt->execute([$id, $s['practiceId']]);
            $cur = $curStmt->fetch();
            if (!$cur) {
                Router::json(404, ['error' => 'Pacient nebyl nalezen.']);
            }
            $b = $ctx['body'];
            $now = Router::nowIso();

            $pdo->prepare(
                'UPDATE patients SET
                   name = ?, category = ?, is_food_producing = ?, equine_passport_status = ?,
                   species_code = ?, species_name = ?, breed = ?, sex = ?, birth_date = ?,
                   external_ids_json = ?, clinical_alerts_json = ?, tags_json = ?,
                   husbandry_notes = ?, custom_tabs_json = ?, updated_at = ?
                 WHERE id = ? AND practice_id = ?'
            )->execute([
                trim((string)($b['name'] ?? $cur['name'])),
                (string)($b['category'] ?? $cur['category']),
                array_key_exists('isFoodProducing', $b) ? (!empty($b['isFoodProducing']) ? 1 : 0) : $cur['is_food_producing'],
                (string)($b['equinePassportStatus'] ?? $cur['equine_passport_status']),
                (string)($b['speciesCode'] ?? $cur['species_code']),
                (string)($b['speciesName'] ?? $cur['species_name']),
                array_key_exists('breed', $b) ? self::optStr($b['breed']) : $cur['breed'],
                (string)($b['sex'] ?? $cur['sex']),
                array_key_exists('birthDate', $b) ? self::optStr($b['birthDate']) : $cur['birth_date'],
                array_key_exists('externalIds', $b) ? json_encode(array_values((array)$b['externalIds']), JSON_UNESCAPED_UNICODE) : $cur['external_ids_json'],
                array_key_exists('clinicalAlerts', $b) ? json_encode(array_values((array)$b['clinicalAlerts']), JSON_UNESCAPED_UNICODE) : $cur['clinical_alerts_json'],
                array_key_exists('tags', $b) ? json_encode(array_values((array)$b['tags']), JSON_UNESCAPED_UNICODE) : $cur['tags_json'],
                array_key_exists('husbandryNotes', $b) ? self::optStr($b['husbandryNotes']) : $cur['husbandry_notes'],
                array_key_exists('customTabs', $b) ? json_encode(array_values((array)$b['customTabs']), JSON_UNESCAPED_UNICODE) : $cur['custom_tabs_json'],
                $now,
                $id,
                $s['practiceId'],
            ]);

            $curStmt->execute([$id, $s['practiceId']]);
            Router::json(200, ['patient' => self::mapPatient($curStmt->fetch())]);
        });

        // Catalog
        $router->add('GET', '/api/v1/catalog', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            $stmt = $pdo->prepare('SELECT * FROM catalog_items WHERE practice_id = ? AND is_active = 1 ORDER BY item_type, name');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, ['items' => array_map([self::class, 'mapCatalog'], $stmt->fetchAll())]);
        });

        $router->add('POST', '/api/v1/catalog', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $b = $ctx['body'];
            $code = trim((string)($b['code'] ?? ''));
            $name = trim((string)($b['name'] ?? ''));
            if ($code === '' || $name === '') {
                Router::json(400, ['error' => 'Kód a název ceníkové položky jsou povinné.']);
            }
            $id = Router::id('cat');
            $now = Router::nowIso();
            $pdo->prepare(
                'INSERT INTO catalog_items (
                   id, practice_id, code, name, item_type, unit, unit_price_net, vat_rate,
                   purchase_price_net, pricing_mode, margin_pct, supplier_name, notes,
                   is_active, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
            )->execute([
                $id,
                $s['practiceId'],
                $code,
                $name,
                (string)($b['itemType'] ?? 'PROCEDURE'),
                (string)($b['unit'] ?? 'ks'),
                (float)($b['unitPriceNet'] ?? 0),
                (int)($b['vatRate'] ?? 21),
                isset($b['purchasePriceNet']) ? (float)$b['purchasePriceNet'] : null,
                (string)($b['pricingMode'] ?? 'fixed'),
                isset($b['marginPct']) ? (float)$b['marginPct'] : null,
                self::optStr($b['supplierName'] ?? null),
                self::optStr($b['notes'] ?? null),
                $now,
            ]);
            $stmt = $pdo->prepare('SELECT * FROM catalog_items WHERE id = ?');
            $stmt->execute([$id]);
            Router::json(201, ['item' => self::mapCatalog($stmt->fetch())]);
        });

        $router->add('PATCH', '/api/v1/catalog/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $id = (string)$ctx['params']['id'];
            $stmt = $pdo->prepare('SELECT * FROM catalog_items WHERE id = ? AND practice_id = ? AND is_active = 1');
            $stmt->execute([$id, $s['practiceId']]);
            $cur = $stmt->fetch();
            if (!$cur) {
                Router::json(404, ['error' => 'Ceníková položka nebyla nalezena.']);
            }
            $b = $ctx['body'];
            $pdo->prepare(
                'UPDATE catalog_items SET code = ?, name = ?, item_type = ?, unit = ?, unit_price_net = ?, vat_rate = ?, purchase_price_net = ?, pricing_mode = ?, margin_pct = ?, supplier_name = ?, notes = ?, updated_at = ? WHERE id = ? AND practice_id = ?'
            )->execute([
                trim((string)($b['code'] ?? $cur['code'])),
                trim((string)($b['name'] ?? $cur['name'])),
                (string)($b['itemType'] ?? $cur['item_type']),
                (string)($b['unit'] ?? $cur['unit']),
                array_key_exists('unitPriceNet', $b) ? (float)$b['unitPriceNet'] : (float)$cur['unit_price_net'],
                array_key_exists('vatRate', $b) ? (int)$b['vatRate'] : (int)$cur['vat_rate'],
                array_key_exists('purchasePriceNet', $b) ? ($b['purchasePriceNet'] !== null ? (float)$b['purchasePriceNet'] : null) : $cur['purchase_price_net'],
                (string)($b['pricingMode'] ?? $cur['pricing_mode']),
                array_key_exists('marginPct', $b) ? ($b['marginPct'] !== null ? (float)$b['marginPct'] : null) : $cur['margin_pct'],
                array_key_exists('supplierName', $b) ? self::optStr($b['supplierName']) : $cur['supplier_name'],
                array_key_exists('notes', $b) ? self::optStr($b['notes']) : $cur['notes'],
                Router::nowIso(),
                $id,
                $s['practiceId'],
            ]);
            $stmt->execute([$id, $s['practiceId']]);
            Router::json(200, ['item' => self::mapCatalog($stmt->fetch())]);
        });

        $router->add('DELETE', '/api/v1/catalog/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $pdo->prepare('UPDATE catalog_items SET is_active = 0, updated_at = ? WHERE id = ? AND practice_id = ?')
                ->execute([Router::nowIso(), (string)$ctx['params']['id'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        // Taxonomy & USKVBL lookups
        $router->add('GET', '/api/v1/taxonomy/species', static function (array $ctx): void {
            Auth::requireAuth($ctx['pdo']);
            $category = strtoupper(trim((string)($ctx['query']['category'] ?? '')));
            $q = self::normalizeSearchText((string)($ctx['query']['q'] ?? ''));
            $limit = min(100, max(1, (int)($ctx['query']['limit'] ?? 35)));
            $all = self::loadSpeciesCatalog();
            $inCat = $category !== ''
                ? array_values(array_filter($all, static fn(array $s): bool => strtoupper((string)($s['category'] ?? '')) === $category))
                : $all;
            $totalLocal = count($inCat);
            if ($q === '') {
                Router::json(200, ['items' => array_slice($inCat, 0, $limit), 'totalLocal' => $totalLocal]);
                return;
            }
            $scored = [];
            foreach ($inCat as $s) {
                $cs = self::normalizeSearchText((string)($s['czechName'] ?? ''));
                $lat = self::normalizeSearchText((string)($s['latinName'] ?? ''));
                $code = self::normalizeSearchText((string)($s['code'] ?? ''));
                $meta = self::normalizeSearchText(((string)($s['subGroup'] ?? '')) . ' ' . ((string)($s['familyName'] ?? '')));
                $rank = 0;
                if ($cs === $q || $code === $q) {
                    $rank = 100;
                } elseif (str_starts_with($cs, $q)) {
                    $rank = 80;
                } elseif (str_contains($cs, $q)) {
                    $rank = 60;
                } elseif (str_starts_with($lat, $q) || str_contains($lat, $q)) {
                    $rank = 40;
                } elseif (str_contains($meta, $q)) {
                    $rank = 20;
                }
                if ($rank > 0) {
                    $scored[] = ['rank' => $rank, 'item' => $s];
                }
            }
            usort($scored, static fn(array $a, array $b): int => $b['rank'] <=> $a['rank']);
            $items = array_map(static fn(array $x): array => $x['item'], array_slice($scored, 0, $limit));
            Router::json(200, ['items' => $items, 'totalLocal' => $totalLocal]);
        });

        $router->add('GET', '/api/v1/taxonomy/breeds', static function (array $ctx): void {
            Auth::requireAuth($ctx['pdo']);
            $code = strtoupper(trim((string)($ctx['query']['speciesCode'] ?? '')));
            $q = self::normalizeSearchText((string)($ctx['query']['q'] ?? ''));
            $limit = min(100, max(1, (int)($ctx['query']['limit'] ?? 40)));
            $breedsMap = self::loadBreedsCatalog();
            $list = $breedsMap[$code] ?? [];
            if ($q !== '') {
                $list = array_values(array_filter(
                    $list,
                    static fn(string $b): bool => str_contains(self::normalizeSearchText($b), $q)
                ));
            }
            Router::json(200, ['items' => array_slice($list, 0, $limit), 'totalLocal' => count($breedsMap[$code] ?? [])]);
        });

        $router->add('GET', '/api/v1/registries/status', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            Auth::requireStaff($pdo);
            $prepCnt = (int)$pdo->query('SELECT COUNT(*) FROM uskvbl_preparations')->fetchColumn();
            $pkgCnt = (int)$pdo->query('SELECT COUNT(*) FROM uskvbl_packages')->fetchColumn();
            $taxMeta = self::loadTaxonomyMetadata();
            Router::json(200, [
                'uskvbl' => [
                    'preparations' => $prepCnt,
                    'packages' => $pkgCnt,
                ],
                'taxonomy' => [
                    'speciesCount' => (int)($taxMeta['speciesCount'] ?? count(self::loadSpeciesCatalog())),
                    'breedCount' => (int)($taxMeta['breedCount'] ?? 0),
                    'syncedAt' => $taxMeta['syncedAt'] ?? null,
                    'source' => $taxMeta['source'] ?? 'Vetivo Taxonomie',
                ],
            ]);
        });

        $router->add('GET', '/api/v1/uskvbl/preparations/:id/spc', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            Auth::requireStaff($pdo);
            $prepId = trim((string)($ctx['params']['id'] ?? ''));
            $refresh = ((string)($ctx['query']['refresh'] ?? '')) === '1';

            $stmt = $pdo->prepare('SELECT * FROM uskvbl_preparations WHERE preparation_id = ? LIMIT 1');
            $stmt->execute([$prepId]);
            $r = $stmt->fetch();
            if (!$r) {
                Router::error(404, 'Přípravek ÚSKVBL nebyl nalezen.');
                return;
            }

            $pkgStmt = $pdo->prepare('SELECT * FROM uskvbl_packages WHERE preparation_id = ?');
            $pkgStmt->execute([$prepId]);
            $packages = array_map(static fn(array $p): array => [
                'packageCode' => (string)$p['package_code'],
                'packageSize' => $p['package_size'],
                'issueClassName' => $p['issue_class_name'],
                'packageInvalidDate' => $p['package_invalid_date'],
            ], $pkgStmt->fetchAll());

            $spcId = trim((string)($r['spc_id'] ?? ''));
            $spcExt = ltrim(strtolower(trim((string)($r['spc_extension'] ?? ''))), '.');
            $spcUrl = ($spcId !== '' && $spcExt !== '')
                ? "https://www.uskvbl.cz/attachments/spc/{$spcId}.{$spcExt}"
                : null;

            $spcStatus = $spcUrl ? 'external_only' : 'unavailable';
            $spcNote = $spcUrl
                ? 'Oficiální SPC dokument je dostupný přímo na webu ÚSKVBL.'
                : 'Pro tento přípravek není v registru ÚSKVBL připojen soubor SPC.';
            $sections = [];
            $fullText = null;
            $fetchedAt = null;

            // Check cache unless refresh=1
            if (!$refresh) {
                $cacheStmt = $pdo->prepare('SELECT * FROM uskvbl_spc_cache WHERE preparation_id = ? LIMIT 1');
                $cacheStmt->execute([$prepId]);
                $cached = $cacheStmt->fetch();
                if ($cached) {
                    $spcStatus = (string)($cached['status'] ?? $spcStatus);
                    $spcNote = $cached['note'] !== null ? (string)$cached['note'] : $spcNote;
                    $sections = Router::parseJson($cached['sections_json'], []);
                    $fullText = $cached['full_text'] !== null ? (string)$cached['full_text'] : null;
                    $fetchedAt = $cached['fetched_at'] !== null ? (string)$cached['fetched_at'] : null;
                }
            }

            // Try live DOCX or DOC extraction from uskvbl.cz when not cached (or refresh=1)
            if (($fetchedAt === null || $refresh) && $spcUrl !== null && in_array($spcExt, ['docx', 'doc'], true)) {
                $extracted = $spcExt === 'docx'
                    ? (class_exists('ZipArchive') ? self::fetchAndParseDocxSpc($spcUrl) : null)
                    : self::fetchAndParseBinaryDocSpc($spcUrl);
                if ($extracted !== null) {
                    $spcStatus = 'parsed';
                    $spcNote = 'Text příbalového letáku (SPC) byl načten přímo z oficiálního zdroje ÚSKVBL.';
                    $sections = $extracted['sections'];
                    $fullText = $extracted['fullText'];
                    $fetchedAt = Router::nowIso();
                    $pdo->prepare(
                        'INSERT INTO uskvbl_spc_cache (preparation_id, spc_url, spc_extension, status, note, sections_json, full_text, fetched_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                         ON DUPLICATE KEY UPDATE spc_url=VALUES(spc_url), spc_extension=VALUES(spc_extension), status=VALUES(status), note=VALUES(note), sections_json=VALUES(sections_json), full_text=VALUES(full_text), fetched_at=VALUES(fetched_at)'
                    )->execute([
                        $prepId,
                        $spcUrl,
                        $spcExt,
                        $spcStatus,
                        $spcNote,
                        json_encode($sections, JSON_UNESCAPED_UNICODE),
                        $fullText,
                        $fetchedAt,
                    ]);
                }
            }

            Router::json(200, [
                'preparationId' => (string)$r['preparation_id'],
                'name' => (string)$r['name'],
                'registrationNumber' => $r['registration_number'],
                'holderName' => $r['holder_name'],
                'registrationDate' => $r['registration_date'],
                'targetSpecies' => Router::parseJson($r['target_species_json'], []),
                'substances' => Router::parseJson($r['substances_json'], []),
                'atc' => Router::parseJson($r['atc_json'], []),
                'cancelledInfo' => $r['cancelled_info'],
                'packages' => $packages,
                'spcUrl' => $spcUrl,
                'spcExtension' => $spcExt !== '' ? $spcExt : null,
                'spcStatus' => $spcStatus,
                'spcNote' => $spcNote,
                'sections' => $sections,
                'fullText' => $fullText,
                'fetchedAt' => $fetchedAt,
            ]);
        });

        $router->add('GET', '/api/v1/uskvbl/search', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            Auth::requireStaff($pdo);
            $q = trim((string)($ctx['query']['q'] ?? ''));
            $speciesFilter = trim((string)($ctx['query']['species'] ?? ''));
            $limit = min(100, max(1, (int)($ctx['query']['limit'] ?? 50)));
            $offset = max(0, (int)($ctx['query']['offset'] ?? 0));

            $where = [];
            $params = [];
            if ($q !== '') {
                $like = '%' . $q . '%';
                $where[] = '(name LIKE ? OR registration_number LIKE ? OR substances_json LIKE ? OR holder_name LIKE ? OR target_species_json LIKE ?)';
                array_push($params, $like, $like, $like, $like, $like);
            }
            if ($speciesFilter !== '') {
                $where[] = 'target_species_json LIKE ?';
                $params[] = '%"' . $speciesFilter . '"%';
            }
            $whereSql = count($where) > 0 ? ('WHERE ' . implode(' AND ', $where)) : '';

            $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM uskvbl_preparations {$whereSql}");
            $cntStmt->execute($params);
            $total = (int)$cntStmt->fetchColumn();

            if ($q !== '') {
                $stmt = $pdo->prepare(
                    "SELECT * FROM uskvbl_preparations {$whereSql} ORDER BY (name LIKE ?) DESC, name LIMIT {$limit} OFFSET {$offset}"
                );
                $stmt->execute([...$params, $q . '%']);
            } else {
                $stmt = $pdo->prepare(
                    "SELECT * FROM uskvbl_preparations {$whereSql} ORDER BY name LIMIT {$limit} OFFSET {$offset}"
                );
                $stmt->execute($params);
            }
            $pkgStmt = $pdo->prepare('SELECT * FROM uskvbl_packages WHERE preparation_id = ?');
            $preparations = [];
            foreach ($stmt->fetchAll() as $r) {
                $pkgStmt->execute([$r['preparation_id']]);
                $preparations[] = [
                    'preparationId' => (string)$r['preparation_id'],
                    'name' => (string)$r['name'],
                    'registrationNumber' => $r['registration_number'],
                    'holderName' => $r['holder_name'],
                    'registrationDate' => $r['registration_date'],
                    'spcId' => $r['spc_id'],
                    'spcExtension' => $r['spc_extension'],
                    'targetSpecies' => Router::parseJson($r['target_species_json'], []),
                    'substances' => Router::parseJson($r['substances_json'], []),
                    'atc' => Router::parseJson($r['atc_json'], []),
                    'cancelledInfo' => $r['cancelled_info'],
                    'packages' => array_map(static fn(array $p): array => [
                        'packageCode' => (string)$p['package_code'],
                        'packageSize' => $p['package_size'],
                        'issueClassId' => $p['issue_class_id'],
                        'issueClassName' => $p['issue_class_name'],
                    ], $pkgStmt->fetchAll()),
                ];
            }
            Router::json(200, [
                'preparations' => $preparations,
                'total' => $total,
                'limit' => $limit,
                'offset' => $offset,
            ]);
        });

        $router->add('GET', '/api/v1/uskvbl/substances/:name', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            Auth::requireStaff($pdo);
            $name = trim(urldecode((string)($ctx['params']['name'] ?? '')));
            if ($name === '') {
                Router::error(400, 'Chybí název léčivé látky.');
                return;
            }
            $stmt = $pdo->prepare(
                'SELECT * FROM uskvbl_preparations WHERE substances_json LIKE ? ORDER BY name LIMIT 250'
            );
            $stmt->execute(['%' . $name . '%']);
            $nameLower = mb_strtolower($name, 'UTF-8');

            $preps = [];
            $activeCount = 0;
            $atcSet = [];
            $speciesCounts = [];
            $holderCounts = [];
            $coSubCounts = [];

            foreach ($stmt->fetchAll() as $r) {
                $subs = Router::parseJson($r['substances_json'], []);
                $matched = false;
                foreach ($subs as $s) {
                    if (mb_strtolower((string)$s, 'UTF-8') === $nameLower || str_contains(mb_strtolower((string)$s, 'UTF-8'), $nameLower)) {
                        $matched = true;
                        break;
                    }
                }
                if (!$matched) {
                    continue;
                }
                $species = Router::parseJson($r['target_species_json'], []);
                $atc = Router::parseJson($r['atc_json'], []);
                $isActive = empty($r['cancelled_info']);
                if ($isActive) {
                    $activeCount++;
                }
                foreach ($atc as $code) {
                    $c = trim((string)$code);
                    if ($c !== '') {
                        $atcSet[$c] = true;
                    }
                }
                foreach ($species as $sp) {
                    $spName = trim((string)$sp);
                    if ($spName !== '') {
                        $speciesCounts[$spName] = ($speciesCounts[$spName] ?? 0) + 1;
                    }
                }
                $holder = trim((string)($r['holder_name'] ?? ''));
                if ($holder !== '') {
                    $holderCounts[$holder] = ($holderCounts[$holder] ?? 0) + 1;
                }
                foreach ($subs as $s) {
                    $sName = trim((string)$s);
                    if ($sName !== '' && mb_strtolower($sName, 'UTF-8') !== $nameLower) {
                        $coSubCounts[$sName] = ($coSubCounts[$sName] ?? 0) + 1;
                    }
                }
                $preps[] = [
                    'preparationId' => (string)$r['preparation_id'],
                    'name' => (string)$r['name'],
                    'registrationNumber' => $r['registration_number'],
                    'holderName' => $r['holder_name'],
                    'targetSpecies' => $species,
                    'substances' => $subs,
                    'atc' => $atc,
                    'cancelledInfo' => $r['cancelled_info'],
                ];
            }

            arsort($speciesCounts);
            arsort($holderCounts);
            arsort($coSubCounts);

            $speciesList = [];
            foreach (array_slice($speciesCounts, 0, 20, true) as $sp => $cnt) {
                $speciesList[] = ['species' => (string)$sp, 'count' => (int)$cnt];
            }
            $holderList = [];
            foreach (array_slice($holderCounts, 0, 15, true) as $h => $cnt) {
                $holderList[] = ['name' => (string)$h, 'count' => (int)$cnt];
            }
            $coList = [];
            foreach (array_slice($coSubCounts, 0, 15, true) as $cs => $cnt) {
                $coList[] = ['name' => (string)$cs, 'count' => (int)$cnt];
            }

            Router::json(200, [
                'name' => $name,
                'preparationCount' => count($preps),
                'activeCount' => $activeCount,
                'atcCodes' => array_keys($atcSet),
                'targetSpecies' => $speciesList,
                'holders' => $holderList,
                'coSubstances' => $coList,
                'preparations' => $preps,
            ]);
        });

        $router->add('GET', '/api/v1/uskvbl/wiki', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            Auth::requireStaff($pdo);
            $type = strtolower(trim((string)($ctx['query']['type'] ?? '')));
            $value = trim((string)($ctx['query']['value'] ?? ''));
            if ($value === '' || !in_array($type, ['atc', 'species', 'holder'], true)) {
                Router::error(400, 'Neplatný dotaz do Wiki ÚSKVBL.');
                return;
            }
            if ($type === 'atc') {
                $stmt = $pdo->prepare('SELECT * FROM uskvbl_preparations WHERE atc_json LIKE ? ORDER BY name LIMIT 120');
                $stmt->execute(['%' . $value . '%']);
            } elseif ($type === 'species') {
                $stmt = $pdo->prepare('SELECT * FROM uskvbl_preparations WHERE target_species_json LIKE ? ORDER BY name LIMIT 120');
                $stmt->execute(['%"' . $value . '"%']);
            } else {
                $stmt = $pdo->prepare('SELECT * FROM uskvbl_preparations WHERE holder_name LIKE ? ORDER BY name LIMIT 120');
                $stmt->execute(['%' . $value . '%']);
            }
            $preps = [];
            foreach ($stmt->fetchAll() as $r) {
                $preps[] = [
                    'preparationId' => (string)$r['preparation_id'],
                    'name' => (string)$r['name'],
                    'registrationNumber' => $r['registration_number'],
                    'holderName' => $r['holder_name'],
                    'targetSpecies' => Router::parseJson($r['target_species_json'], []),
                    'substances' => Router::parseJson($r['substances_json'], []),
                    'atc' => Router::parseJson($r['atc_json'], []),
                    'cancelledInfo' => $r['cancelled_info'],
                ];
            }
            Router::json(200, ['type' => $type, 'value' => $value, 'preparations' => $preps]);
        });

        $router->add('GET', '/api/v1/uskvbl/directory', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            Auth::requireStaff($pdo);
            $kind = strtolower(trim((string)($ctx['query']['kind'] ?? 'substances')));
            if (!in_array($kind, ['substances', 'indications', 'species'], true)) {
                Router::error(400, 'Neplatný parametr kind.');
                return;
            }
            $rows = $pdo->query('SELECT substances_json, atc_json, target_species_json FROM uskvbl_preparations')->fetchAll();

            if ($kind === 'substances') {
                $counts = [];
                $speciesBySub = [];
                foreach ($rows as $r) {
                    $subs = Router::parseJson($r['substances_json'], []);
                    $sp = Router::parseJson($r['target_species_json'], []);
                    foreach ($subs as $s) {
                        $name = trim((string)$s);
                        if ($name === '') continue;
                        $counts[$name] = ($counts[$name] ?? 0) + 1;
                        if (!isset($speciesBySub[$name])) $speciesBySub[$name] = [];
                        foreach (array_slice($sp, 0, 4) as $x) {
                            $xn = trim((string)$x);
                            if ($xn !== '') $speciesBySub[$name][$xn] = true;
                        }
                    }
                }
                arsort($counts);
                $items = [];
                foreach ($counts as $name => $cnt) {
                    $items[] = [
                        'name' => (string)$name,
                        'count' => (int)$cnt,
                        'speciesSample' => array_slice(array_keys($speciesBySub[$name] ?? []), 0, 5),
                    ];
                }
                Router::json(200, ['kind' => 'substances', 'total' => count($items), 'items' => $items]);
                return;
            }

            if ($kind === 'indications') {
                $counts = [];
                $subsByCode = [];
                foreach ($rows as $r) {
                    $atcs = Router::parseJson($r['atc_json'], []);
                    $subs = Router::parseJson($r['substances_json'], []);
                    $seenGroups = [];
                    foreach ($atcs as $code) {
                        $c = strtoupper(trim((string)$code));
                        if (strlen($c) < 3) continue;
                        $grp = strlen($c) >= 4 ? substr($c, 0, 4) : $c;
                        if (isset($seenGroups[$grp])) continue;
                        $seenGroups[$grp] = true;
                        $counts[$grp] = ($counts[$grp] ?? 0) + 1;
                        if (!isset($subsByCode[$grp])) $subsByCode[$grp] = [];
                        foreach (array_slice($subs, 0, 3) as $s) {
                            $sn = trim((string)$s);
                            if ($sn !== '') $subsByCode[$grp][$sn] = true;
                        }
                    }
                }
                arsort($counts);
                $items = [];
                foreach ($counts as $code => $cnt) {
                    $items[] = [
                        'code' => (string)$code,
                        'count' => (int)$cnt,
                        'sampleSubstances' => array_slice(array_keys($subsByCode[$code] ?? []), 0, 5),
                    ];
                }
                Router::json(200, ['kind' => 'indications', 'total' => count($items), 'items' => $items]);
                return;
            }

            $spCounts = [];
            foreach ($rows as $r) {
                $sp = Router::parseJson($r['target_species_json'], []);
                foreach ($sp as $x) {
                    $xn = trim((string)$x);
                    if ($xn === '') continue;
                    $spCounts[$xn] = ($spCounts[$xn] ?? 0) + 1;
                }
            }
            arsort($spCounts);
            $items = [];
            foreach ($spCounts as $species => $cnt) {
                $items[] = ['species' => (string)$species, 'count' => (int)$cnt];
            }
            Router::json(200, ['kind' => 'species', 'total' => count($items), 'items' => $items]);
        });

        $router->add('POST', '/api/v1/uskvbl/ai-consult', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            $b = $ctx['body'];
            $question = trim((string)($b['question'] ?? ''));
            if ($question === '') {
                Router::error(400, 'Zadejte klinický dotaz.');
                return;
            }
            $norm = self::normalizeSearchText($question);

            // 1. Detect species from natural Czech text
            $speciesRules = [
                'koně' => ['kun', 'kone', 'koni', 'klisn', 'hrib', 'hrebc', 'valach', 'kopyt'],
                'psi' => ['pes', 'psa', 'psovi', 'psi', 'psu', 'sten', 'fen'],
                'kočky' => ['kock', 'kocour', 'kote', 'kotat'],
                'skot' => ['skot', 'krav', 'telat', 'tele', 'byk', 'jalovic', 'dojnic'],
                'prasata' => ['pras', 'selat', 'sele', 'svin', 'kanec'],
                'králíci' => ['kralik', 'kralic'],
                'ovce' => ['ovc', 'beran', 'jehn'],
                'kozy' => ['koz', 'kuzl'],
                'kur domácí' => ['slep', 'kur', 'drubez', 'brojler'],
            ];
            $detectedSpecies = trim((string)($b['species'] ?? ''));
            if ($detectedSpecies === '') {
                foreach ($speciesRules as $sp => $keywords) {
                    foreach ($keywords as $kw) {
                        if (str_contains($norm, $kw)) {
                            $detectedSpecies = $sp;
                            break 2;
                        }
                    }
                }
            }

            // 2. Detect clinical themes & map to ATCvet / substance needles
            $themes = [
                [
                    'id' => 'colic',
                    'label' => 'Kolika / spazmus GIT',
                    'keywords' => ['kolik', 'krec', 'spazm', 'bolest brich', 'nadym'],
                    'atc' => ['QA03', 'QN02', 'QM01A'],
                    'substances' => ['Butylscopolamin', 'Metamizol', 'Flunixin', 'Meloxicam'],
                    'note' => 'U kolikových stavů se zvažují spasmolytika (např. butylskopolamin + metamizol) a viscerální analgetika (flunixin / meloxikam). Vždy nejprve vyloučit chirurgickou příčinu a posoudit hydrataci.',
                ],
                [
                    'id' => 'inflammation',
                    'label' => 'Zánět / bolest / pohybový aparát',
                    'keywords' => ['zanic', 'zanet', 'kopyt', 'kulh', 'bolest', 'otok', 'artrit', 'kloub', 'sval', 'slach', 'horeck', 'teplot'],
                    'atc' => ['QM01A', 'QM01', 'QH02'],
                    'substances' => ['Flunixin', 'Meloxicam', 'Phenylbutazon', 'Carprofen', 'Ketoprofen', 'Firocoxib'],
                    'note' => 'Pro tlumení zánětu a bolesti se volí NSAID registrované pro daný druh (např. flunixin, meloxikam, ketoprofen, firokoxib).',
                ],
                [
                    'id' => 'infection',
                    'label' => 'Bakteriální infekce / antibiotická terapie',
                    'keywords' => ['hnis', 'infekc', 'bakter', 'absces', 'rana', 'kasel', 'zapar', 'mastit', 'pruj', 'mocov'],
                    'atc' => ['QJ01'],
                    'substances' => ['Amoxicillin', 'Penicillin', 'Trimethoprim', 'Sulfadiazin', 'Doxycyclin', 'Ceftiofur', 'Gentamicin'],
                    'note' => 'Antibiotikum volit přednostně úzkospektré dle citlivosti a zásad uvážlivého používání ATB (kategorie D/C před B).',
                ],
                [
                    'id' => 'derm',
                    'label' => 'Kůže, uši, oči / antiseptika',
                    'keywords' => ['kuz', 'kozn', 'sved', 'alerg', 'uch', 'otit', 'oko', 'oci', 'sampon', 'plisen', 'kvasin'],
                    'atc' => ['QD08', 'QD01', 'QD07', 'QD11', 'QS01', 'QS02'],
                    'substances' => ['Chlorhexidin', 'Miconazol', 'Oclacitinib', 'Prednisolon'],
                    'note' => 'Lokální dermatologická / otologická léčba dle cytologie (bakterie vs. Malassezia).',
                ],
                [
                    'id' => 'parasites',
                    'label' => 'Paraziti (odčervení / ektoparaziti)',
                    'keywords' => ['parazit', 'odcerv', 'cerv', 'tasemn', 'skrkav', 'blech', 'klist', 'svrab', 'demod'],
                    'atc' => ['QP52', 'QP53', 'QP54'],
                    'substances' => ['Praziquantel', 'Fenbendazol', 'Fluralaner', 'Ivermectin', 'Selamectin'],
                    'note' => 'Volba antiparazitika podle cílového spektra a druhu zvířete.',
                ],
                [
                    'id' => 'sedation',
                    'label' => 'Sedace / anestezie',
                    'keywords' => ['sedac', 'uklidn', 'anestez', 'uspan', 'narkoz'],
                    'atc' => ['QN05', 'QN01'],
                    'substances' => ['Xylazin', 'Detomidin', 'Medetomidin', 'Ketamin', 'Butorphanol'],
                    'note' => 'Sedaci titrovat podle hmotnosti, druhu a hemodynamického stavu pacienta.',
                ],
                [
                    'id' => 'metabolic',
                    'label' => 'Metabolické poruchy (Ca / Mg / ketóza)',
                    'keywords' => ['tetani', 'hypokalc', 'hypomagn', 'mlecna horeck', 'ketoz', 'vapnik', 'horcik'],
                    'atc' => ['QA12', 'QB05'],
                    'substances' => ['Calcii gluconas', 'Magnesii chloridum'],
                    'note' => 'Pomalá i.v. aplikace za kontroly srdeční akce.',
                ],
            ];

            $matchedThemes = [];
            $atcTargets = [];
            $subTargets = [];
            foreach ($themes as $th) {
                foreach ($th['keywords'] as $kw) {
                    if (str_contains($norm, $kw)) {
                        $matchedThemes[] = $th;
                        foreach ($th['atc'] as $a) $atcTargets[$a] = true;
                        foreach ($th['substances'] as $s) $subTargets[$s] = true;
                        break;
                    }
                }
            }

            // 3. Build clinical warnings (interactions & species contraindications)
            $warnings = [];
            $hasColic = count(array_filter($matchedThemes, static fn(array $t): bool => $t['id'] === 'colic')) > 0;
            $hasInflam = count(array_filter($matchedThemes, static fn(array $t): bool => $t['id'] === 'inflammation')) > 0;
            if ($hasColic && $hasInflam) {
                $warnings[] = 'Souběh zánětu a koliky: NEKOMBINUJTE dvě různá NSAID (např. flunixin + meloxikam/fenylbutazon) ani NSAID s kortikosteroidy — hrozí těžké poškození GIT sliznice a ledvin. Zvolte jedno vhodné NSAID (např. flunixin nebo meloxikam) a případně kombinujte se spasmolytikem (butylskopolamin).';
            }
            if ($detectedSpecies === 'koně') {
                $warnings[] = 'Koně: vždy ověřte v průkazu koně, zda je určen k produkci potravin (ochranné lhůty v SPC), a u flunixinu/fenylbutazonu se vyhněte intramuskulárnímu podání (riziko klostridiové myozitidy).';
            } elseif ($detectedSpecies === 'králíci') {
                $warnings[] = 'Králíci: STRIKTNÍ ZÁKAZ fipronilu (fatální toxicita) a perorálních penicilinů/amoxicilinu/linkosamidů (fatální enterotoxémie).';
            } elseif ($detectedSpecies === 'kočky') {
                $warnings[] = 'Kočky: přísně hlídat dávkování NSAID a enrofloxacinu (riziko retinotoxicity); permethrin je pro kočky silně toxický.';
            } elseif ($detectedSpecies === 'skot') {
                $warnings[] = 'Skot: u všech léčiv striktně evidujte ochranné lhůty pro maso a mléko; skot je až 10× citlivější na xylazin než koně.';
            }

            // 4. Query real ÚSKVBL preparations matching species + themes
            $sql = 'SELECT * FROM uskvbl_preparations WHERE (cancelled_info IS NULL OR cancelled_info = "")';
            $params = [];
            if ($detectedSpecies !== '') {
                $sql .= ' AND target_species_json LIKE ?';
                $params[] = '%"' . $detectedSpecies . '"%';
            }
            $orClauses = [];
            foreach (array_keys($atcTargets) as $atcPrefix) {
                $orClauses[] = 'atc_json LIKE ?';
                $params[] = '%"' . $atcPrefix . '%';
            }
            foreach (array_keys($subTargets) as $subNeedle) {
                $orClauses[] = 'substances_json LIKE ?';
                $params[] = '%' . $subNeedle . '%';
            }
            if (count($orClauses) > 0) {
                $sql .= ' AND (' . implode(' OR ', $orClauses) . ')';
            }
            $sql .= ' ORDER BY name LIMIT 40';

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $candidates = [];
            foreach ($stmt->fetchAll() as $r) {
                $subs = Router::parseJson($r['substances_json'], []);
                $atcs = Router::parseJson($r['atc_json'], []);
                $species = Router::parseJson($r['target_species_json'], []);
                $score = 0;
                $reasons = [];
                foreach (array_keys($subTargets) as $sn) {
                    foreach ($subs as $s) {
                        if (stripos((string)$s, $sn) !== false) {
                            $score += 3;
                            $reasons[$sn] = true;
                        }
                    }
                }
                foreach (array_keys($atcTargets) as $ap) {
                    foreach ($atcs as $a) {
                        if (stripos((string)$a, $ap) === 0) {
                            $score += 2;
                        }
                    }
                }
                $candidates[] = [
                    'score' => $score,
                    'preparationId' => (string)$r['preparation_id'],
                    'name' => (string)$r['name'],
                    'registrationNumber' => $r['registration_number'],
                    'holderName' => $r['holder_name'],
                    'targetSpecies' => $species,
                    'substances' => $subs,
                    'atc' => $atcs,
                    'matchedReasons' => array_keys($reasons),
                ];
            }
            usort($candidates, static fn(array $a, array $b): int => $b['score'] <=> $a['score'] ?: strcmp($a['name'], $b['name']));
            $recommended = array_slice($candidates, 0, 12);

            $summaryParts = [];
            if ($detectedSpecies !== '') {
                $summaryParts[] = 'Rozpoznaný druh: ' . $detectedSpecies . '.';
            }
            if (count($matchedThemes) > 0) {
                foreach ($matchedThemes as $t) {
                    $summaryParts[] = $t['label'] . ': ' . $t['note'];
                }
            } else {
                $summaryParts[] = 'V dotazu nebyl jednoznačně rozpoznán konkrétní klinický syndrom — zobrazuji nejrelevantnější registrované přípravky ÚSKVBL. Zkuste doplnit druh zvířete a hlavní příznak (např. kolika, zánět, infekce, kašel, paraziti).';
            }

            $summaryText = implode(' ', $summaryParts);
            $aiSource = 'uskvbl-local';
            $geminiKey = Router::resolvePracticeGeminiKey($pdo, $s['practiceId']);
            if ($geminiKey !== '') {
                $drugListText = implode("\n", array_map(
                    static fn(array $d): string => '- ' . $d['name'] . ' (' . implode(', ', array_slice($d['substances'], 0, 3)) . '; cílové druhy: ' . implode(', ', array_slice($d['targetSpecies'], 0, 4)) . ')',
                    array_slice($recommended, 0, 8)
                ));
                $prompt = "Jsi zkušený český veterinární farmakologický asistent. Odpověz stručně, věcně a odborně česky (max 5 vět) na dotaz veterináře.\n"
                    . "Dotaz: {$question}\n"
                    . ($drugListText !== '' ? "Relevantní registrované přípravky ÚSKVBL v databázi:\n{$drugListText}\n" : '')
                    . 'Vrať POUZE JSON objekt: {"summary": string, "warnings": string[]}. Upozorni na případné kontraindikace, druhová omezení nebo ochranné lhůty.';
                $gem = Router::callGeminiJson($geminiKey, $prompt, 20);
                if (is_array($gem) && !empty($gem['summary'])) {
                    $aiSource = 'gemini-live';
                    $summaryText = trim((string)$gem['summary']);
                    if (is_array($gem['warnings'] ?? null)) {
                        foreach ($gem['warnings'] as $w) {
                            $wStr = trim((string)$w);
                            if ($wStr !== '' && !in_array($wStr, $warnings, true)) {
                                $warnings[] = $wStr;
                            }
                        }
                    }
                }
            }

            Router::json(200, [
                'source' => $aiSource,
                'question' => $question,
                'detectedSpecies' => $detectedSpecies !== '' ? $detectedSpecies : null,
                'detectedThemes' => array_map(static fn(array $t): string => $t['label'], $matchedThemes),
                'summary' => $summaryText,
                'warnings' => $warnings,
                'recommendedPreparations' => $recommended,
                'disclaimer' => 'Orientační podklad vyhledaný nad databází ÚSKVBL. Konečnou volbu léčiva, dávkování a ochranné lhůty vždy posuzuje veterinární lékař dle aktuálního SPC a klinického stavu pacienta.',
            ]);
        });

        // Calendar (core endpoint backed by M02 table, with strict client_portal scoping)
        $router->add('GET', '/api/v1/calendar', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            if ($s['role'] === 'client_portal') {
                $stmt = $pdo->prepare(
                    "SELECT * FROM calendar_events WHERE practice_id = ? AND client_id = ? AND is_private = 0 AND layer <> 'personal' ORDER BY start_at"
                );
                $stmt->execute([$s['practiceId'], $s['clientId'] ?? '']);
            } else {
                $stmt = $pdo->prepare('SELECT * FROM calendar_events WHERE practice_id = ? ORDER BY start_at');
                $stmt->execute([$s['practiceId']]);
            }
            Router::json(200, ['events' => array_map([self::class, 'mapCalendarEvent'], $stmt->fetchAll())]);
        });

        $router->add('POST', '/api/v1/calendar', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $b = $ctx['body'];
            $id = Router::id('cal');
            $now = Router::nowIso();
            $pdo->prepare(
                'INSERT INTO calendar_events (
                   id, practice_id, layer, title, description, start_at, end_at, all_day,
                   client_id, patient_id, location_id, assigned_user_id, priority, status,
                   event_kind, include_in_route, address, gps_lat, gps_lng, is_private, is_completed,
                   sync_source, created_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $id,
                $s['practiceId'],
                (string)($b['layer'] ?? 'vet_work'),
                trim((string)($b['title'] ?? 'Nová událost')),
                self::optStr($b['description'] ?? null),
                (string)($b['startAt'] ?? $now),
                (string)($b['endAt'] ?? $now),
                !empty($b['allDay']) ? 1 : 0,
                self::optStr($b['clientId'] ?? null),
                self::optStr($b['patientId'] ?? null),
                self::optStr($b['locationId'] ?? null),
                self::optStr($b['assignedUserId'] ?? $s['userId']),
                self::optStr($b['priority'] ?? 'normal'),
                (string)($b['status'] ?? 'scheduled'),
                (string)($b['eventKind'] ?? 'field_visit'),
                !empty($b['includeInRoute']) ? 1 : 0,
                self::optStr($b['address'] ?? null),
                isset($b['gpsLat']) ? (float)$b['gpsLat'] : null,
                isset($b['gpsLng']) ? (float)$b['gpsLng'] : null,
                !empty($b['isPrivate']) ? 1 : 0,
                !empty($b['isCompleted']) ? 1 : 0,
                'vet360',
                $now,
            ]);
            $stmt = $pdo->prepare('SELECT * FROM calendar_events WHERE id = ?');
            $stmt->execute([$id]);
            Router::json(201, ['event' => self::mapCalendarEvent($stmt->fetch())]);
        });

        $router->add('PATCH', '/api/v1/calendar/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $id = (string)$ctx['params']['id'];
            $stmt = $pdo->prepare('SELECT * FROM calendar_events WHERE id = ? AND practice_id = ?');
            $stmt->execute([$id, $s['practiceId']]);
            $cur = $stmt->fetch();
            if (!$cur) {
                Router::json(404, ['error' => 'Událost nebyla nalezena.']);
            }
            $b = $ctx['body'];
            $pdo->prepare(
                'UPDATE calendar_events SET
                   layer = ?, title = ?, description = ?, start_at = ?, end_at = ?, all_day = ?,
                   client_id = ?, patient_id = ?, priority = ?, travel_minutes_before = ?,
                   status = ?, event_kind = ?, include_in_route = ?, address = ?, gps_lat = ?, gps_lng = ?,
                   is_private = ?, is_completed = ?
                 WHERE id = ? AND practice_id = ?'
            )->execute([
                (string)($b['layer'] ?? $cur['layer']),
                (string)($b['title'] ?? $cur['title']),
                array_key_exists('description', $b) ? self::optStr($b['description']) : $cur['description'],
                (string)($b['startAt'] ?? $cur['start_at']),
                (string)($b['endAt'] ?? $cur['end_at']),
                array_key_exists('allDay', $b) ? (!empty($b['allDay']) ? 1 : 0) : (int)$cur['all_day'],
                array_key_exists('clientId', $b) ? self::optStr($b['clientId']) : $cur['client_id'],
                array_key_exists('patientId', $b) ? self::optStr($b['patientId']) : $cur['patient_id'],
                array_key_exists('priority', $b) ? self::optStr($b['priority']) : $cur['priority'],
                array_key_exists('travelMinutesBefore', $b) ? ($b['travelMinutesBefore'] !== null ? (int)$b['travelMinutesBefore'] : null) : $cur['travel_minutes_before'],
                (string)($b['status'] ?? $cur['status']),
                (string)($b['eventKind'] ?? $cur['event_kind']),
                array_key_exists('includeInRoute', $b) ? (!empty($b['includeInRoute']) ? 1 : 0) : (int)$cur['include_in_route'],
                array_key_exists('address', $b) ? self::optStr($b['address']) : $cur['address'],
                array_key_exists('gpsLat', $b) ? ($b['gpsLat'] !== null ? (float)$b['gpsLat'] : null) : $cur['gps_lat'],
                array_key_exists('gpsLng', $b) ? ($b['gpsLng'] !== null ? (float)$b['gpsLng'] : null) : $cur['gps_lng'],
                array_key_exists('isPrivate', $b) ? (!empty($b['isPrivate']) ? 1 : 0) : (int)$cur['is_private'],
                array_key_exists('isCompleted', $b) ? (!empty($b['isCompleted']) ? 1 : 0) : (int)$cur['is_completed'],
                $id,
                $s['practiceId'],
            ]);
            $stmt->execute([$id, $s['practiceId']]);
            Router::json(200, ['event' => self::mapCalendarEvent($stmt->fetch())]);
        });

        $router->add('DELETE', '/api/v1/calendar/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $pdo->prepare('DELETE FROM calendar_events WHERE id = ? AND practice_id = ?')
                ->execute([(string)$ctx['params']['id'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        // Backup export
        $router->add('GET', '/api/v1/backup/export', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            $cStmt = $pdo->prepare('SELECT * FROM clients WHERE practice_id = ?');
            $cStmt->execute([$s['practiceId']]);
            $pStmt = $pdo->prepare('SELECT * FROM patients WHERE practice_id = ?');
            $pStmt->execute([$s['practiceId']]);
            $vStmt = $pdo->prepare('SELECT * FROM visits WHERE practice_id = ?');
            $vStmt->execute([$s['practiceId']]);
            $payload = [
                'exportedAt' => Router::nowIso(),
                'practiceId' => $s['practiceId'],
                'clients' => array_map([self::class, 'mapClient'], $cStmt->fetchAll()),
                'patients' => array_map([self::class, 'mapPatient'], $pStmt->fetchAll()),
                'visitsCount' => count($vStmt->fetchAll()),
            ];
            $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
            $html = "<!doctype html><html lang=\"cs\"><meta charset=\"utf-8\"><title>Vetivo Záloha</title>"
                . "<body style=\"font-family:Inter,sans-serif;padding:24px\"><h1>Vetivo Záloha dat praxe</h1>"
                . '<pre style="background:#f4f5f7;padding:16px;border-radius:12px;overflow:auto">'
                . htmlspecialchars($json ?: '{}', ENT_QUOTES, 'UTF-8') . '</pre></body></html>';
            Router::json(200, ['payload' => $payload, 'prohlizecHtml' => $html]);
        });

        // CSV Import Preview + Commit
        $router->add('POST', '/api/v1/import/clients-patients/preview', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $csvText = $ctx['body']['csvText'] ?? null;
            if (!is_string($csvText) || trim($csvText) === '') {
                Router::json(400, ['error' => 'Vložte nebo nahrajte obsah CSV souboru.']);
            }
            $parsed = self::parseCsvClientsPatients($csvText);
            [$byPhone, $byEmail] = self::loadClientLookupMaps($pdo, $s['practiceId']);

            $enriched = [];
            foreach ($parsed['rows'] as $row) {
                if (!empty($row['error'])) {
                    $row['clientAction'] = 'error';
                    $enriched[] = $row;
                    continue;
                }
                $pKey = self::phoneKey($row['phone']);
                $eKey = isset($row['email']) ? strtolower(trim((string)$row['email'])) : '';
                $matched = ($pKey !== '' ? ($byPhone[$pKey]['name'] ?? null) : null)
                    ?? ($eKey !== '' ? ($byEmail[$eKey]['name'] ?? null) : null);
                if ($matched === null) {
                    if ($pKey !== '') {
                        $byPhone[$pKey] = ['id' => '', 'name' => $row['clientName']];
                    }
                    if ($eKey !== '') {
                        $byEmail[$eKey] = ['id' => '', 'name' => $row['clientName']];
                    }
                    $row['clientAction'] = 'new';
                } else {
                    $row['clientAction'] = 'existing';
                    $row['matchedClientName'] = $matched;
                }
                $enriched[] = $row;
            }
            Router::json(200, [
                'delimiter' => $parsed['delimiter'],
                'totalRows' => $parsed['totalRows'],
                'validRows' => $parsed['validRows'],
                'rows' => $enriched,
            ]);
        });

        $router->add('POST', '/api/v1/import/clients-patients/commit', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            $csvText = $ctx['body']['csvText'] ?? null;
            if (!is_string($csvText) || trim($csvText) === '') {
                Router::json(400, ['error' => 'Vložte nebo nahrajte obsah CSV souboru.']);
            }
            $parsed = self::parseCsvClientsPatients($csvText);
            $validRows = array_values(array_filter($parsed['rows'], static fn(array $r): bool => empty($r['error'])));
            if (count($validRows) === 0) {
                Router::json(400, ['error' => 'Soubor neobsahuje žádné platné řádky k importu.']);
            }
            [$byPhone, $byEmail] = self::loadClientLookupMaps($pdo, $s['practiceId']);

            $now = Router::nowIso();
            $year = (int)gmdate('Y');
            $createdClients = 0;
            $createdPatients = 0;

            $pdo->beginTransaction();
            try {
                foreach ($validRows as $row) {
                    $pKey = self::phoneKey($row['phone']);
                    $eKey = isset($row['email']) ? strtolower(trim((string)$row['email'])) : '';
                    $target = ($pKey !== '' ? ($byPhone[$pKey] ?? null) : null)
                        ?? ($eKey !== '' ? ($byEmail[$eKey] ?? null) : null);

                    if ($target === null) {
                        $cliId = Router::id('cli_imp');
                        $addr = [
                            'street' => (string)($row['street'] ?? ''),
                            'city' => (string)($row['city'] ?? ''),
                            'zip' => (string)($row['zip'] ?? ''),
                            'country' => 'CZ',
                        ];
                        $pdo->prepare(
                            'INSERT INTO clients (
                               id, practice_id, type, display_name, ico, dic, farm_number,
                               billing_address_json, field_address_json, gps_lat, gps_lng, arrival_note,
                               phone, phone_secondary, email, fax, data_box_id, website,
                               bank_account, preferred_payment_method, due_days, tags_json, contacts_json,
                               notes, is_active, created_at, updated_at
                             ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, NULL, NULL, ?, NULL, ?, NULL, NULL, NULL, NULL, ?, 14, ?, ?, ?, 1, ?, ?)'
                        )->execute([
                            $cliId,
                            $s['practiceId'],
                            !empty($row['ico']) ? 'company' : 'person',
                            $row['clientName'],
                            $row['ico'] ?? null,
                            json_encode($addr, JSON_UNESCAPED_UNICODE),
                            $row['phone'],
                            $row['email'] ?? null,
                            'bank_transfer',
                            '[]',
                            '[]',
                            'Import z CSV',
                            $now,
                            $now,
                        ]);
                        $target = ['id' => $cliId, 'name' => $row['clientName']];
                        if ($pKey !== '') {
                            $byPhone[$pKey] = $target;
                        }
                        if ($eKey !== '') {
                            $byEmail[$eKey] = $target;
                        }
                        $createdClients++;
                    }

                    if (!empty($row['patientName'])) {
                        $patId = Router::id('pat_imp');
                        $uid = sprintf('VET-%s-%d-%s', strtoupper($row['speciesCode'] ?: 'ZVI'), $year, strtoupper(bin2hex(random_bytes(3))));
                        $extIds = !empty($row['microchip']) ? [['type' => 'CHIP', 'value' => $row['microchip']]] : [];
                        $ownerHist = [['clientId' => $target['id'], 'clientName' => $target['name'], 'fromDate' => substr($now, 0, 10)]];
                        $pdo->prepare(
                            'INSERT INTO patients (
                               id, practice_id, uid, qr_payload_url, client_id, name, category,
                               is_food_producing, equine_passport_status, species_code, species_name,
                               breed, sex, is_birth_date_approx, is_group, animal_count,
                               external_ids_json, clinical_alerts_json, tags_json, owner_history_json, custom_tabs_json,
                               is_active, created_at, updated_at
                             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?, ?, ?, ?, 1, ?, ?)'
                        )->execute([
                            $patId,
                            $s['practiceId'],
                            $uid,
                            'https://vet360.cz/p/' . $uid,
                            $target['id'],
                            $row['patientName'],
                            $row['category'],
                            !empty($row['isFoodProducing']) ? 1 : 0,
                            'NOT_APPLICABLE',
                            strtoupper((string)$row['speciesCode']),
                            (string)$row['speciesName'],
                            $row['breed'] ?? null,
                            'UNKNOWN',
                            json_encode($extIds, JSON_UNESCAPED_UNICODE),
                            '[]',
                            '[]',
                            json_encode($ownerHist, JSON_UNESCAPED_UNICODE),
                            '[]',
                            $now,
                            $now,
                        ]);
                        $createdPatients++;
                    }
                }
                $pdo->commit();
            } catch (\Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                Router::json(500, ['error' => 'Import do MySQL selhal.']);
            }

            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'import', $s['practiceId'], 'CSV_IMPORT', "CSV import: +{$createdClients} klientů, +{$createdPatients} pacientů");
            Router::json(200, ['ok' => true, 'createdClients' => $createdClients, 'createdPatients' => $createdPatients]);
        });

        // Audit logs
        $router->add('GET', '/api/v1/audit-logs', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            $stmt = $pdo->prepare('SELECT * FROM audit_logs WHERE practice_id = ? ORDER BY created_at DESC LIMIT 100');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, [
                'logs' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'actorUserId' => (string)$r['actor_user_id'],
                    'actorName' => (string)$r['actor_name'],
                    'entityType' => (string)$r['entity_type'],
                    'entityId' => (string)$r['entity_id'],
                    'action' => (string)$r['action'],
                    'summary' => (string)$r['summary'],
                    'createdAt' => (string)$r['created_at'],
                ], $stmt->fetchAll()),
            ]);
        });

        // User Activity Heartbeat (tracks active time & visited sections)
        $router->add('POST', '/api/v1/activity/heartbeat', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            self::ensureActivityTables($pdo);

            $b = is_array($ctx['body']) ? $ctx['body'] : [];
            $sessionId = preg_replace('/[^a-zA-Z0-9_-]/', '', trim((string)($b['sessionId'] ?? '')));
            if ($sessionId === '') {
                $sessionId = 'act_' . substr(hash('sha256', (string)$s['token']), 0, 24);
            }
            $sessionId = substr($sessionId, 0, 64);

            $surface = strtolower(trim((string)($b['appSurface'] ?? 'desktop')));
            if (!in_array($surface, ['desktop', 'mobile', 'tablet', 'portal'], true)) {
                $surface = 'desktop';
            }
            $section = mb_substr(trim((string)($b['section'] ?? 'Přehled')), 0, 120, 'UTF-8');
            if ($section === '') {
                $section = 'Přehled';
            }
            $delta = max(0, min(120, (int)($b['deltaSeconds'] ?? 0)));
            $detail = isset($b['detail']) ? mb_substr(trim((string)$b['detail']), 0, 250, 'UTF-8') : '';
            $deviceInfo = mb_substr(trim((string)($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 180, 'UTF-8');
            $now = Router::nowIso();

            $curStmt = $pdo->prepare('SELECT * FROM user_activity_sessions WHERE id = ? AND practice_id = ? LIMIT 1');
            $curStmt->execute([$sessionId, $s['practiceId']]);
            $cur = $curStmt->fetch();

            if (!$cur) {
                $sectionsMap = [$section => max(0, $delta)];
                $pdo->prepare(
                    'INSERT INTO user_activity_sessions (
                        id, practice_id, user_id, user_name, user_email, app_surface, device_info,
                        started_at, last_seen_at, active_seconds, last_section, sections_json, actions_count
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
                )->execute([
                    $sessionId,
                    $s['practiceId'],
                    $s['userId'],
                    $s['fullName'],
                    $s['email'],
                    $surface,
                    $deviceInfo,
                    $now,
                    $now,
                    $delta,
                    $section,
                    json_encode($sectionsMap, JSON_UNESCAPED_UNICODE),
                ]);

                $pdo->prepare(
                    'INSERT INTO user_activity_events (
                        id, practice_id, session_id, user_id, user_name, app_surface, event_type, section, detail, created_at
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    Router::id('aev'),
                    $s['practiceId'],
                    $sessionId,
                    $s['userId'],
                    $s['fullName'],
                    $surface,
                    'section',
                    $section,
                    $detail !== '' ? $detail : "Otevřel sekci {$section}",
                    $now,
                ]);
            } else {
                $sectionsMap = Router::parseJson($cur['sections_json'] ?? '{}', []);
                if (!is_array($sectionsMap)) {
                    $sectionsMap = [];
                }
                $sectionsMap[$section] = (int)($sectionsMap[$section] ?? 0) + $delta;
                $sectionChanged = ((string)($cur['last_section'] ?? '')) !== $section;
                $nextActions = (int)$cur['actions_count'] + ($sectionChanged || $detail !== '' ? 1 : 0);

                $pdo->prepare(
                    'UPDATE user_activity_sessions
                     SET last_seen_at = ?, active_seconds = active_seconds + ?, last_section = ?, sections_json = ?, actions_count = ?
                     WHERE id = ? AND practice_id = ?'
                )->execute([
                    $now,
                    $delta,
                    $section,
                    json_encode($sectionsMap, JSON_UNESCAPED_UNICODE),
                    $nextActions,
                    $sessionId,
                    $s['practiceId'],
                ]);

                if ($sectionChanged || $detail !== '') {
                    $pdo->prepare(
                        'INSERT INTO user_activity_events (
                            id, practice_id, session_id, user_id, user_name, app_surface, event_type, section, detail, created_at
                         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                    )->execute([
                        Router::id('aev'),
                        $s['practiceId'],
                        $sessionId,
                        $s['userId'],
                        $s['fullName'],
                        $surface,
                        $detail !== '' ? 'action' : 'section',
                        $section,
                        $detail !== '' ? $detail : "Přešel do sekce {$section}",
                        $now,
                    ]);
                }
            }

            Router::json(200, ['ok' => true, 'sessionId' => $sessionId]);
        });

        // Admin Activity & Usage Telemetry Report (strictly admin-only)
        $router->add('GET', '/api/v1/admin/activity-report', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            self::ensureActivityTables($pdo);

            $days = max(1, min(365, (int)($ctx['query']['days'] ?? 30)));
            $filterUserId = trim((string)($ctx['query']['userId'] ?? ''));
            $sinceIso = gmdate('Y-m-d\TH:i:s.000\Z', time() - $days * 86400);
            $onlineCutoff = time() - 180; // active within last 3 minutes

            // Fetch all practice users so even users with 0 activity are visible ("jestli někdo v systému byl")
            $uStmt = $pdo->prepare('SELECT id, full_name, email, role, is_active FROM users WHERE practice_id = ? ORDER BY full_name');
            $uStmt->execute([$s['practiceId']]);
            $allUsers = $uStmt->fetchAll();

            // Fetch sessions in period
            $sessSql = 'SELECT * FROM user_activity_sessions WHERE practice_id = ? AND last_seen_at >= ?';
            $sessArgs = [$s['practiceId'], $sinceIso];
            if ($filterUserId !== '') {
                $sessSql .= ' AND user_id = ?';
                $sessArgs[] = $filterUserId;
            }
            $sessSql .= ' ORDER BY last_seen_at DESC LIMIT 200';
            $sessStmt = $pdo->prepare($sessSql);
            $sessStmt->execute($sessArgs);
            $sessRows = $sessStmt->fetchAll();

            $perUserMap = [];
            foreach ($allUsers as $u) {
                $uid = (string)$u['id'];
                if ($filterUserId !== '' && $uid !== $filterUserId) {
                    continue;
                }
                $perUserMap[$uid] = [
                    'userId' => $uid,
                    'fullName' => (string)$u['full_name'],
                    'email' => (string)$u['email'],
                    'role' => (string)$u['role'],
                    'isActive' => ((int)$u['is_active']) === 1,
                    'sessionsCount' => 0,
                    'totalActiveSeconds' => 0,
                    'lastSeenAt' => null,
                    'lastSection' => null,
                    'isOnlineNow' => false,
                    'surfaces' => [],
                    'sectionTotals' => [],
                ];
            }

            $sessionsOut = [];
            $totalSeconds = 0;
            foreach ($sessRows as $r) {
                $uid = (string)$r['user_id'];
                $secs = (int)$r['active_seconds'];
                $totalSeconds += $secs;
                $secMap = Router::parseJson($r['sections_json'] ?? '{}', []);
                if (!is_array($secMap)) {
                    $secMap = [];
                }
                $lastSeenTs = strtotime((string)$r['last_seen_at']) ?: 0;
                $isOnline = $lastSeenTs >= $onlineCutoff;

                if (!isset($perUserMap[$uid])) {
                    $perUserMap[$uid] = [
                        'userId' => $uid,
                        'fullName' => (string)$r['user_name'],
                        'email' => (string)$r['user_email'],
                        'role' => 'vet_doctor',
                        'isActive' => true,
                        'sessionsCount' => 0,
                        'totalActiveSeconds' => 0,
                        'lastSeenAt' => null,
                        'lastSection' => null,
                        'isOnlineNow' => false,
                        'surfaces' => [],
                        'sectionTotals' => [],
                    ];
                }
                $perUserMap[$uid]['sessionsCount']++;
                $perUserMap[$uid]['totalActiveSeconds'] += $secs;
                if ($perUserMap[$uid]['lastSeenAt'] === null || (string)$r['last_seen_at'] > (string)$perUserMap[$uid]['lastSeenAt']) {
                    $perUserMap[$uid]['lastSeenAt'] = (string)$r['last_seen_at'];
                    $perUserMap[$uid]['lastSection'] = $r['last_section'] ? (string)$r['last_section'] : null;
                }
                if ($isOnline) {
                    $perUserMap[$uid]['isOnlineNow'] = true;
                }
                $surf = (string)$r['app_surface'];
                if (!in_array($surf, $perUserMap[$uid]['surfaces'], true)) {
                    $perUserMap[$uid]['surfaces'][] = $surf;
                }
                foreach ($secMap as $k => $v) {
                    $perUserMap[$uid]['sectionTotals'][(string)$k] = (int)($perUserMap[$uid]['sectionTotals'][(string)$k] ?? 0) + (int)$v;
                }

                $sessionsOut[] = [
                    'id' => (string)$r['id'],
                    'userId' => $uid,
                    'userName' => (string)$r['user_name'],
                    'userEmail' => (string)$r['user_email'],
                    'appSurface' => $surf,
                    'startedAt' => (string)$r['started_at'],
                    'lastSeenAt' => (string)$r['last_seen_at'],
                    'activeSeconds' => $secs,
                    'lastSection' => $r['last_section'] ? (string)$r['last_section'] : null,
                    'sections' => $secMap,
                    'actionsCount' => (int)$r['actions_count'],
                    'isOnlineNow' => $isOnline,
                ];
            }

            $perUserOut = [];
            $activeUsersCount = 0;
            $onlineNowCount = 0;
            foreach ($perUserMap as $u) {
                if ($u['sessionsCount'] > 0) {
                    $activeUsersCount++;
                }
                if ($u['isOnlineNow']) {
                    $onlineNowCount++;
                }
                arsort($u['sectionTotals']);
                $topSections = array_slice(array_keys($u['sectionTotals']), 0, 4);
                unset($u['sectionTotals']);
                $u['topSections'] = $topSections;
                $perUserOut[] = $u;
            }

            // Merge activity events + audit_logs into one rich chronological timeline
            $evSql = 'SELECT * FROM user_activity_events WHERE practice_id = ? AND created_at >= ?';
            $evArgs = [$s['practiceId'], $sinceIso];
            if ($filterUserId !== '') {
                $evSql .= ' AND user_id = ?';
                $evArgs[] = $filterUserId;
            }
            $evSql .= ' ORDER BY created_at DESC LIMIT 120';
            $evStmt = $pdo->prepare($evSql);
            $evStmt->execute($evArgs);

            $timeline = [];
            foreach ($evStmt->fetchAll() as $e) {
                $timeline[] = [
                    'id' => (string)$e['id'],
                    'source' => 'activity',
                    'userId' => (string)$e['user_id'],
                    'userName' => (string)$e['user_name'],
                    'appSurface' => (string)$e['app_surface'],
                    'kind' => (string)$e['section'],
                    'summary' => (string)($e['detail'] ?: $e['section']),
                    'createdAt' => (string)$e['created_at'],
                ];
            }

            $audSql = 'SELECT * FROM audit_logs WHERE practice_id = ? AND created_at >= ?';
            $audArgs = [$s['practiceId'], $sinceIso];
            if ($filterUserId !== '') {
                $audSql .= ' AND actor_user_id = ?';
                $audArgs[] = $filterUserId;
            }
            $audSql .= ' ORDER BY created_at DESC LIMIT 120';
            $audStmt = $pdo->prepare($audSql);
            $audStmt->execute($audArgs);
            foreach ($audStmt->fetchAll() as $a) {
                $timeline[] = [
                    'id' => 'aud_' . (string)$a['id'],
                    'source' => 'audit',
                    'userId' => (string)$a['actor_user_id'],
                    'userName' => (string)$a['actor_name'],
                    'appSurface' => 'system',
                    'kind' => (string)$a['action'],
                    'summary' => (string)$a['summary'],
                    'createdAt' => (string)$a['created_at'],
                ];
            }

            usort($timeline, static fn(array $a, array $b): int => strcmp($b['createdAt'], $a['createdAt']));
            $timeline = array_slice($timeline, 0, 150);

            Router::json(200, [
                'days' => $days,
                'summary' => [
                    'totalSessions' => count($sessionsOut),
                    'totalActiveSeconds' => $totalSeconds,
                    'activeUsersCount' => $activeUsersCount,
                    'onlineNowCount' => $onlineNowCount,
                ],
                'perUser' => $perUserOut,
                'sessions' => $sessionsOut,
                'timeline' => $timeline,
            ]);
        });
    }

    private static function ensureActivityTables(PDO $pdo): void
    {
        static $ready = false;
        if ($ready) {
            return;
        }
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS user_activity_sessions (
                id VARCHAR(64) PRIMARY KEY,
                practice_id VARCHAR(64) NOT NULL,
                user_id VARCHAR(64) NOT NULL,
                user_name VARCHAR(190) NOT NULL,
                user_email VARCHAR(190) NOT NULL,
                app_surface VARCHAR(32) NOT NULL,
                device_info VARCHAR(190) NULL,
                started_at VARCHAR(40) NOT NULL,
                last_seen_at VARCHAR(40) NOT NULL,
                active_seconds INT NOT NULL DEFAULT 0,
                last_section VARCHAR(120) NULL,
                sections_json TEXT NULL,
                actions_count INT NOT NULL DEFAULT 0,
                INDEX idx_uas_practice_seen (practice_id, last_seen_at),
                INDEX idx_uas_user (user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
        );
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS user_activity_events (
                id VARCHAR(64) PRIMARY KEY,
                practice_id VARCHAR(64) NOT NULL,
                session_id VARCHAR(64) NOT NULL,
                user_id VARCHAR(64) NOT NULL,
                user_name VARCHAR(190) NOT NULL,
                app_surface VARCHAR(32) NOT NULL,
                event_type VARCHAR(32) NOT NULL,
                section VARCHAR(120) NOT NULL,
                detail VARCHAR(255) NULL,
                created_at VARCHAR(40) NOT NULL,
                INDEX idx_uae_practice_created (practice_id, created_at),
                INDEX idx_uae_user (user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
        );
        $ready = true;
    }

    private static function optStr(mixed $v): ?string
    {
        if ($v === null) {
            return null;
        }
        $s = trim((string)$v);
        return $s === '' ? null : $s;
    }

    private static function phoneKey(string $phone): string
    {
        $digits = preg_replace('/\D/', '', $phone) ?: '';
        return strlen($digits) > 9 ? substr($digits, -9) : $digits;
    }

    private static function loadClientLookupMaps(PDO $pdo, string $practiceId): array
    {
        $stmt = $pdo->prepare('SELECT id, display_name, phone, email FROM clients WHERE practice_id = ? AND is_active = 1');
        $stmt->execute([$practiceId]);
        $byPhone = [];
        $byEmail = [];
        foreach ($stmt->fetchAll() as $c) {
            $pk = self::phoneKey((string)$c['phone']);
            if ($pk !== '') {
                $byPhone[$pk] = ['id' => (string)$c['id'], 'name' => (string)$c['display_name']];
            }
            if (!empty($c['email'])) {
                $byEmail[strtolower(trim((string)$c['email']))] = ['id' => (string)$c['id'], 'name' => (string)$c['display_name']];
            }
        }
        return [$byPhone, $byEmail];
    }

    private static function parseCsvClientsPatients(string $rawInput): array
    {
        $cleaned = preg_replace('/^\xEF\xBB\xBF/', '', str_replace(["\r\n", "\r"], "\n", $rawInput)) ?: '';
        $lines = array_values(array_filter(explode("\n", $cleaned), static fn(string $l): bool => trim($l) !== ''));
        if (count($lines) < 2) {
            return ['delimiter' => ';', 'totalRows' => 0, 'validRows' => 0, 'rows' => []];
        }
        $semi = substr_count($lines[0], ';');
        $tab = substr_count($lines[0], "\t");
        $comma = substr_count($lines[0], ',');
        $delimiter = ($tab >= $semi && $tab >= $comma && $tab > 0) ? "\t" : ($semi >= $comma ? ';' : ',');

        $headersRaw = str_getcsv($lines[0], $delimiter);
        $headers = array_map(static fn(?string $h): string => self::asciiNorm((string)$h), $headersRaw);
        $used = [];
        $findCol = static function (array $patterns) use ($headers, &$used): int {
            foreach ($patterns as $pat) {
                foreach ($headers as $idx => $h) {
                    if (!isset($used[$idx]) && preg_match($pat, $h) === 1) {
                        $used[$idx] = true;
                        return $idx;
                    }
                }
            }
            return -1;
        };

        $colSpecies = $findCol(['/^druh\b/', '/druh zvirete/', '/\bdruh\b/', '/\bspecies\b/']);
        $colBreed = $findCol(['/\bplemeno\b/', '/\brasa\b/', '/\bbreed\b/']);
        $colChip = $findCol(['/\bcip\b/', '/mikrocip/', '/\bchip\b/']);
        $colPhone = $findCol(['/\btelefon\b/', '/\bmobil\b/', '/\btel\b/', '/\bphone\b/']);
        $colEmail = $findCol(['/e-?mail/', '/\bmail\b/']);
        $colIco = $findCol(['/^ico$/', '/\bico\b/', '/^ic$/']);
        $colCity = $findCol(['/\bmesto\b/', '/\bobec\b/', '/\bcity\b/']);
        $colPatient = $findCol(['/\bpacient\b/', '/jmeno zvirete/', '/\bzvire\b/', '/\bpatient\b/']);
        $colClient = $findCol(['/\bmajitel\b/', '/\bklient\b/', '/\bfirma\b/', '/\bnazev\b/', '/\bjmeno\b/']);

        $rows = [];
        $count = count($lines);
        for ($i = 1; $i < $count; $i++) {
            $cells = str_getcsv($lines[$i], $delimiter);
            $allEmpty = true;
            foreach ($cells as $c) {
                if (trim((string)$c) !== '') {
                    $allEmpty = false;
                    break;
                }
            }
            if ($allEmpty) {
                continue;
            }
            $get = static fn(int $idx): string => ($idx >= 0 && isset($cells[$idx])) ? trim((string)$cells[$idx]) : '';
            $clientName = $get($colClient >= 0 ? $colClient : 0);
            $phone = $get($colPhone);
            $email = $get($colEmail) ?: null;
            $ico = $get($colIco) ?: null;
            $city = $get($colCity) ?: null;
            $patientName = $get($colPatient) ?: null;
            $breed = $get($colBreed) ?: null;
            $microchip = $get($colChip) ?: null;
            $rawSpecies = $get($colSpecies);

            $sp = self::inferSpecies($rawSpecies, $patientName !== null);
            $digits = preg_replace('/\D/', '', $phone) ?: '';
            $error = null;
            if ($clientName === '') {
                $error = 'Chybí jméno majitele / klienta.';
            } elseif ($phone === '') {
                $error = 'Chybí telefonní číslo klienta.';
            } elseif (strlen($digits) < 6) {
                $error = 'Neplatné telefonní číslo klienta.';
            } elseif ($patientName !== null && $rawSpecies === '') {
                $error = 'Chybí druh zvířete u zadaného pacienta.';
            } elseif ($patientName !== null && !$sp['known']) {
                $error = "Neznámý druh zvířete: „{$rawSpecies}“.";
            }

            $rows[] = [
                'rowIndex' => $i,
                'clientName' => $clientName,
                'phone' => $phone,
                'email' => $email,
                'ico' => $ico,
                'city' => $city,
                'patientName' => $patientName,
                'speciesName' => $sp['speciesName'],
                'speciesCode' => $sp['speciesCode'],
                'category' => $sp['category'],
                'isFoodProducing' => $sp['isFoodProducing'],
                'breed' => $breed,
                'microchip' => $microchip,
                'error' => $error,
            ];
        }

        $validCount = count(array_filter($rows, static fn(array $r): bool => $r['error'] === null));
        return ['delimiter' => $delimiter, 'totalRows' => count($rows), 'validRows' => $validCount, 'rows' => $rows];
    }

    private static function asciiNorm(string $s): string
    {
        $map = [
            'á'=>'a','č'=>'c','ď'=>'d','é'=>'e','ě'=>'e','í'=>'i','ň'=>'n','ó'=>'o','ř'=>'r','š'=>'s','ť'=>'t','ú'=>'u','ů'=>'u','ý'=>'y','ž'=>'z',
            'Á'=>'a','Č'=>'c','Ď'=>'d','É'=>'e','Ě'=>'e','Í'=>'i','Ň'=>'n','Ó'=>'o','Ř'=>'r','Š'=>'s','Ť'=>'t','Ú'=>'u','Ů'=>'u','Ý'=>'y','Ž'=>'z',
        ];
        return strtolower(trim(strtr($s, $map)));
    }

    private static function inferSpecies(string $raw, bool $hasPatient): array
    {
        $norm = self::asciiNorm($raw);
        if ($norm === '') {
            return ['speciesName' => $hasPatient ? '' : '—', 'speciesCode' => '', 'category' => 'COMPANION', 'isFoodProducing' => false, 'known' => !$hasPatient];
        }
        foreach (self::defaultSpeciesCatalog() as $sp) {
            if (self::asciiNorm($sp['czechName']) === $norm || strtolower($sp['code']) === $norm) {
                return [
                    'speciesName' => $sp['czechName'],
                    'speciesCode' => $sp['code'],
                    'category' => $sp['category'],
                    'isFoodProducing' => $sp['defaultFoodProducing'],
                    'known' => true,
                ];
            }
        }
        if (preg_match('/\b(pes|fena|stene)\b/', $norm)) {
            return ['speciesName' => 'Pes domácí', 'speciesCode' => 'PES', 'category' => 'COMPANION', 'isFoodProducing' => false, 'known' => true];
        }
        if (preg_match('/\b(kock\w*|kocour\w*)\b/', $norm)) {
            return ['speciesName' => 'Kočka domácí', 'speciesCode' => 'KOC', 'category' => 'COMPANION', 'isFoodProducing' => false, 'known' => true];
        }
        if (preg_match('/\b(kun|klisn\w*|hreb\w*|ponik\w*)\b/', $norm)) {
            return ['speciesName' => 'Kůň domácí', 'speciesCode' => 'KON', 'category' => 'EQUINE', 'isFoodProducing' => false, 'known' => true];
        }
        if (preg_match('/\b(skot\w*|krav\w*|byk\w*|tel\w*)\b/', $norm)) {
            return ['speciesName' => 'Skot domácí', 'speciesCode' => 'SKO', 'category' => 'LIVESTOCK', 'isFoodProducing' => true, 'known' => true];
        }
        return ['speciesName' => trim($raw), 'speciesCode' => '', 'category' => 'COMPANION', 'isFoodProducing' => false, 'known' => false];
    }

    private static function defaultSpeciesCatalog(): array
    {
        return [
            ['code' => 'PES', 'czechName' => 'Pes domácí', 'latinName' => 'Canis lupus familiaris', 'category' => 'COMPANION', 'defaultFoodProducing' => false],
            ['code' => 'KOC', 'czechName' => 'Kočka domácí', 'latinName' => 'Felis catus', 'category' => 'COMPANION', 'defaultFoodProducing' => false],
            ['code' => 'KRA', 'czechName' => 'Králík domácí', 'latinName' => 'Oryctolagus cuniculus', 'category' => 'COMPANION', 'defaultFoodProducing' => false],
            ['code' => 'KON', 'czechName' => 'Kůň domácí', 'latinName' => 'Equus caballus', 'category' => 'EQUINE', 'defaultFoodProducing' => false],
            ['code' => 'SKO', 'czechName' => 'Skot domácí', 'latinName' => 'Bos taurus', 'category' => 'LIVESTOCK', 'defaultFoodProducing' => true],
            ['code' => 'OVC', 'czechName' => 'Ovce domácí', 'latinName' => 'Ovis aries', 'category' => 'LIVESTOCK', 'defaultFoodProducing' => true],
            ['code' => 'KOZ', 'czechName' => 'Koza domácí', 'latinName' => 'Capra hircus', 'category' => 'LIVESTOCK', 'defaultFoodProducing' => true],
            ['code' => 'PRA', 'czechName' => 'Prase domácí', 'latinName' => 'Sus scrofa domesticus', 'category' => 'LIVESTOCK', 'defaultFoodProducing' => true],
            ['code' => 'MOR', 'czechName' => 'Morče domácí', 'latinName' => 'Cavia porcellus', 'category' => 'EXOTIC', 'defaultFoodProducing' => false],
            ['code' => 'EXO', 'czechName' => 'Exotický pták / plaz', 'latinName' => 'Exotica', 'category' => 'EXOTIC', 'defaultFoodProducing' => false],
            ['code' => 'DIV', 'czechName' => 'Volně žijící živočich', 'latinName' => 'Wildlife', 'category' => 'WILDLIFE', 'defaultFoodProducing' => false],
        ];
    }

    private static function defaultPracticeSettings(): array
    {
        return [
            'timezone' => 'Europe/Prague',
            'timeFormat' => '24h',
            'dateFormat' => 'DD.MM.YYYY',
            'notifyActivity' => true,
            'notifyLowStock' => true,
            'lowStockThreshold' => 10,
            'emailInvoices' => true,
            'supportAccess' => true,
            'marketingUpdates' => false,
            'communicationChannels' => ['email' => true, 'sms' => false],
            'language' => 'cs',
            'currency' => 'CZK',
            'defaultVatRate' => 21,
            'vatRateSchedule' => [
                ['id' => 'vat_std_2024', 'category' => 'standard', 'rate' => 21, 'validFrom' => '2024-01-01', 'label' => 'Základní sazba (veterinární výkony a služby)'],
                ['id' => 'vat_red_2024', 'category' => 'reduced', 'rate' => 12, 'validFrom' => '2024-01-01', 'label' => 'Snížená sazba (samostatný prodej léčiv)'],
                ['id' => 'vat_zero_2024', 'category' => 'zero', 'rate' => 0, 'validFrom' => '2024-01-01', 'label' => 'Osvobozeno / bez DPH (0 %)'],
            ],
            'aiDictationEnabled' => true,
            'aiSoapAutoStructure' => true,
            'aiTone' => 'clinical',
            'aiMaskSensitiveData' => true,
            'smtpHost' => 'smtp.webglobe.cz',
            'smtpPort' => 465,
            'smtpEncryption' => 'ssl',
            'smtpLogin' => '',
            'smtpFromName' => 'Vetivo Ordinace',
            'smtpFromEmail' => '',
            'smtpBlockUnauthorizedIps' => false,
            'authorizedIps' => [],
            'crmNotifications' => [
                'newVisit' => true,
                'overdueInvoice' => true,
                'vaccineReminder' => true,
                'labResult' => true,
            ],
            'kanbanStages' => [
                ['id' => 'scheduled', 'label' => 'Naplánováno', 'color' => '#6358de'],
                ['id' => 'in_progress', 'label' => 'V ordinaci / výjezdu', 'color' => '#009260'],
                ['id' => 'waiting_lab', 'label' => 'Čeká na laboratoř', 'color' => '#d97706'],
                ['id' => 'completed', 'label' => 'Dokončeno', 'color' => '#0f766e'],
            ],
            'customAttributes' => [
                ['id' => 'attr_insurance', 'entity' => 'patient', 'label' => 'Pojišťovna mazlíčka', 'type' => 'text'],
                ['id' => 'attr_stable_zone', 'entity' => 'client', 'label' => 'Výjezdní zóna', 'type' => 'text'],
            ],
            'consentGroups' => [
                ['id' => 'gdpr_care', 'name' => 'Souhlas se zpracováním údajů pro veterinární péči', 'required' => true],
                ['id' => 'gdpr_vaccine', 'name' => 'E-mailové a SMS upomínky vakcinací', 'required' => false],
                ['id' => 'gdpr_portal', 'name' => 'Zpřístupnění zpráv v portálu majitele', 'required' => false],
            ],
            'invoiceDueDays' => 14,
        ];
    }

    public static function mapUser(array $u): array
    {
        return [
            'id' => (string)($u['id'] ?? ''),
            'practiceId' => (string)($u['practice_id'] ?? ''),
            'clientId' => isset($u['client_id']) && $u['client_id'] !== null ? (string)$u['client_id'] : null,
            'email' => (string)($u['email'] ?? ''),
            'fullName' => (string)($u['full_name'] ?? ''),
            'role' => (string)($u['role'] ?? 'assistant'),
            'isActive' => ((int)($u['is_active'] ?? 1)) === 1,
            'createdAt' => (string)($u['created_at'] ?? ''),
        ];
    }

    public static function mapPractice(?array $r): ?array
    {
        if (!$r) {
            return null;
        }
        return [
            'id' => (string)$r['id'],
            'name' => (string)$r['name'],
            'ico' => $r['ico'],
            'dic' => $r['dic'],
            'isVatPayer' => ((int)$r['is_vat_payer']) === 1,
            'iban' => $r['iban'],
            'phone' => $r['phone'],
            'email' => $r['email'],
            'website' => $r['website'] ?? null,
            'street' => $r['street'] ?? null,
            'city' => $r['city'] ?? null,
            'zip' => $r['zip'] ?? null,
            'country' => $r['country'] ?? 'Česká republika',
            'isActive' => ((int)($r['is_active'] ?? 1)) === 1,
            'createdAt' => (string)($r['created_at'] ?? ''),
        ];
    }

    public static function mapClient(array $r): array
    {
        return [
            'id' => (string)$r['id'],
            'practiceId' => (string)$r['practice_id'],
            'type' => (string)$r['type'],
            'displayName' => (string)$r['display_name'],
            'ico' => $r['ico'],
            'dic' => $r['dic'],
            'farmNumber' => $r['farm_number'],
            'billingAddress' => Router::parseJson($r['billing_address_json'], ['street' => '', 'city' => '', 'zip' => '', 'country' => 'CZ']),
            'fieldAddress' => $r['field_address_json'] ? Router::parseJson($r['field_address_json'], null) : null,
            'gpsLat' => $r['gps_lat'] !== null ? (float)$r['gps_lat'] : null,
            'gpsLng' => $r['gps_lng'] !== null ? (float)$r['gps_lng'] : null,
            'arrivalNote' => $r['arrival_note'],
            'phone' => (string)$r['phone'],
            'phoneSecondary' => $r['phone_secondary'] ?? null,
            'email' => $r['email'],
            'fax' => $r['fax'] ?? null,
            'dataBoxId' => $r['data_box_id'] ?? null,
            'website' => $r['website'] ?? null,
            'bankAccount' => $r['bank_account'] ?? null,
            'preferredPaymentMethod' => $r['preferred_payment_method'] ?? null,
            'dueDays' => $r['due_days'] !== null ? (int)$r['due_days'] : null,
            'tags' => Router::parseJson($r['tags_json'] ?? '[]', []),
            'contactPersons' => Router::parseJson($r['contacts_json'] ?? '[]', []),
            'notes' => $r['notes'],
            'isActive' => ((int)$r['is_active']) === 1,
            'createdAt' => (string)$r['created_at'],
            'updatedAt' => (string)$r['updated_at'],
        ];
    }

    public static function mapPatient(array $r): array
    {
        return [
            'id' => (string)$r['id'],
            'practiceId' => (string)$r['practice_id'],
            'uid' => (string)$r['uid'],
            'qrPayloadUrl' => (string)$r['qr_payload_url'],
            'clientId' => (string)$r['client_id'],
            'name' => (string)$r['name'],
            'category' => (string)$r['category'],
            'isFoodProducing' => ((int)$r['is_food_producing']) === 1,
            'equinePassportStatus' => (string)$r['equine_passport_status'],
            'speciesCode' => (string)$r['species_code'],
            'speciesName' => (string)$r['species_name'],
            'latinName' => $r['latin_name'],
            'familyName' => $r['family_name'],
            'itisTsn' => $r['itis_tsn'],
            'breed' => $r['breed'],
            'sex' => (string)$r['sex'],
            'birthDate' => $r['birth_date'],
            'isBirthDateApprox' => ((int)$r['is_birth_date_approx']) === 1,
            'isGroup' => ((int)$r['is_group']) === 1,
            'animalCount' => (int)$r['animal_count'],
            'groupOrLocationTag' => $r['group_or_location_tag'],
            'externalIds' => Router::parseJson($r['external_ids_json'] ?? '[]', []),
            'clinicalAlerts' => Router::parseJson($r['clinical_alerts_json'] ?? '[]', []),
            'tags' => Router::parseJson($r['tags_json'] ?? '[]', []),
            'husbandryNotes' => $r['husbandry_notes'],
            'wildlifeOriginNote' => $r['wildlife_origin_note'],
            'wildlifeOutcome' => $r['wildlife_outcome'],
            'ownerHistory' => Router::parseJson($r['owner_history_json'] ?? '[]', []),
            'customTabs' => Router::parseJson($r['custom_tabs_json'] ?? '[]', []),
            'isActive' => ((int)$r['is_active']) === 1,
            'createdAt' => (string)$r['created_at'],
            'updatedAt' => (string)$r['updated_at'],
        ];
    }

    public static function mapCatalog(array $r): array
    {
        return [
            'id' => (string)$r['id'],
            'practiceId' => (string)$r['practice_id'],
            'code' => (string)$r['code'],
            'name' => (string)$r['name'],
            'itemType' => (string)$r['item_type'],
            'unit' => (string)$r['unit'],
            'unitPriceNet' => (float)$r['unit_price_net'],
            'vatRate' => (int)$r['vat_rate'],
            'purchasePriceNet' => $r['purchase_price_net'] !== null ? (float)$r['purchase_price_net'] : null,
            'pricingMode' => (string)($r['pricing_mode'] ?? 'fixed'),
            'marginPct' => $r['margin_pct'] !== null ? (float)$r['margin_pct'] : null,
            'supplierName' => $r['supplier_name'] ?? null,
            'notes' => $r['notes'] ?? null,
            'uskvblPreparationId' => $r['uskvbl_preparation_id'],
            'uskvblRegistrationNumber' => $r['uskvbl_registration_number'],
            'issueClassName' => $r['issue_class_name'],
            'dispensingMode' => $r['dispensing_mode'],
            'activeSubstance' => $r['active_substance'],
            'atcVet' => $r['atc_vet'],
            'isActive' => ((int)$r['is_active']) === 1,
            'updatedAt' => (string)$r['updated_at'],
        ];
    }

    public static function mapCalendarEvent(array $r): array
    {
        return [
            'id' => (string)$r['id'],
            'practiceId' => (string)$r['practice_id'],
            'layer' => (string)$r['layer'],
            'title' => (string)$r['title'],
            'description' => $r['description'],
            'startAt' => (string)$r['start_at'],
            'endAt' => (string)$r['end_at'],
            'allDay' => ((int)$r['all_day']) === 1,
            'clientId' => $r['client_id'],
            'patientId' => $r['patient_id'],
            'locationId' => $r['location_id'],
            'assignedUserId' => $r['assigned_user_id'],
            'priority' => $r['priority'],
            'status' => (string)$r['status'],
            'eventKind' => (string)($r['event_kind'] ?? 'field_visit'),
            'includeInRoute' => ((int)($r['include_in_route'] ?? 0)) === 1,
            'address' => $r['address'] ?? null,
            'gpsLat' => $r['gps_lat'] !== null ? (float)$r['gps_lat'] : null,
            'gpsLng' => $r['gps_lng'] !== null ? (float)$r['gps_lng'] : null,
            'isPrivate' => ((int)($r['is_private'] ?? 0)) === 1,
            'isCompleted' => ((int)($r['is_completed'] ?? 0)) === 1,
            'createdAt' => (string)$r['created_at'],
        ];
    }

    private static function normalizeSearchText(string $value): string
    {
        $s = mb_strtolower(trim($value), 'UTF-8');
        static $map = [
            'á' => 'a', 'č' => 'c', 'ď' => 'd', 'é' => 'e', 'ě' => 'e',
            'í' => 'i', 'ň' => 'n', 'ó' => 'o', 'ř' => 'r', 'š' => 's',
            'ť' => 't', 'ú' => 'u', 'ů' => 'u', 'ý' => 'y', 'ž' => 'z',
            'ä' => 'a', 'ë' => 'e', 'ï' => 'i', 'ö' => 'o', 'ü' => 'u',
            'ĺ' => 'l', 'ľ' => 'l', 'ŕ' => 'r', 'ô' => 'o',
        ];
        return preg_replace('/\s+/', ' ', strtr($s, $map)) ?? $s;
    }

    private static function taxonomyDataDir(): string
    {
        return dirname(__DIR__) . '/data/taxonomy';
    }

    private static function loadSpeciesCatalog(): array
    {
        static $cache = null;
        if ($cache !== null) {
            return $cache;
        }
        $file = self::taxonomyDataDir() . '/species.json';
        if (is_file($file)) {
            $raw = file_get_contents($file);
            if ($raw !== false) {
                $decoded = json_decode($raw, true);
                if (is_array($decoded) && count($decoded) > 0) {
                    $cache = $decoded;
                    return $cache;
                }
            }
        }
        $cache = self::defaultSpeciesCatalog();
        return $cache;
    }

    private static function loadBreedsCatalog(): array
    {
        static $cache = null;
        if ($cache !== null) {
            return $cache;
        }
        $file = self::taxonomyDataDir() . '/breeds.json';
        if (is_file($file)) {
            $raw = file_get_contents($file);
            if ($raw !== false) {
                $decoded = json_decode($raw, true);
                if (is_array($decoded) && count($decoded) > 0) {
                    $normalized = [];
                    foreach ($decoded as $k => $v) {
                        if (is_array($v)) {
                            $normalized[strtoupper((string)$k)] = array_values(array_map('strval', $v));
                        }
                    }
                    $cache = $normalized;
                    return $cache;
                }
            }
        }
        $cache = [
            'PES' => ['Labradorský retriever', 'Německý ovčák', 'Jezevčík', 'Zlatý retriever', 'Australský ovčák', 'Kříženec'],
            'KOC' => ['Evropská krátkosrstá', 'Britská krátkosrstá', 'Mainská mývalí', 'Ragdoll'],
            'KON' => ['Český teplokrevník', 'Anglický plnokrevník', 'Fríský kůň', 'Hafling', 'Shetlandský pony'],
            'SKO' => ['Český strakatý skot', 'Holštýnský skot', 'Charolais', 'Aberdeen Angus'],
        ];
        return $cache;
    }

    private static function loadTaxonomyMetadata(): array
    {
        $file = self::taxonomyDataDir() . '/metadata.json';
        if (is_file($file)) {
            $raw = file_get_contents($file);
            if ($raw !== false) {
                $decoded = json_decode($raw, true);
                if (is_array($decoded)) {
                    return $decoded;
                }
            }
        }
        return [];
    }

    private static function fetchAndParseDocxSpc(string $url): ?array
    {
        $ctx = stream_context_create([
            'http' => [
                'timeout' => 10,
                'user_agent' => 'Vetivo/1.0 (+https://vetivo.cz)',
            ],
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
            ],
        ]);
        $bin = @file_get_contents($url, false, $ctx);
        if ($bin === false || strlen($bin) < 100) {
            return null;
        }
        $tmp = tempnam(sys_get_temp_dir(), 'vetspc_');
        if ($tmp === false) {
            return null;
        }
        try {
            file_put_contents($tmp, $bin);
            $zip = new \ZipArchive();
            if ($zip->open($tmp) !== true) {
                return null;
            }
            $xml = $zip->getFromName('word/document.xml');
            $zip->close();
            if ($xml === false || $xml === '') {
                return null;
            }
            $xml = preg_replace('/<\/w:tc>/', '  ', $xml) ?? $xml;
            $xml = preg_replace('/<\/w:tr>/', "\n", $xml) ?? $xml;
            $xml = preg_replace('/<\/w:p>/', "\n", $xml) ?? $xml;
            $xml = preg_replace('/<w:tab[^>]*\/>/', ' ', $xml) ?? $xml;
            $xml = preg_replace('/<w:br[^>]*\/>/', "\n", $xml) ?? $xml;
            $text = html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1, 'UTF-8');
            $lines = array_values(array_filter(
                array_map(static fn(string $l): string => trim(preg_replace('/[ \t]{2,}/', ' ', $l) ?? $l), explode("\n", $text)),
                static fn(string $l): bool => $l !== ''
            ));
            $fullText = implode("\n", $lines);
            if ($fullText === '') {
                return null;
            }
            $sections = [];
            $curTitle = 'Souhrn údajů o přípravku (SPC)';
            $curBody = [];
            foreach ($lines as $line) {
                if (preg_match('/^([1-9](?:\.[0-9]{1,2})?)\.?[ \t]*([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ].{2,110})$/u', $line, $m)) {
                    if (count($curBody) > 0) {
                        $sections[] = ['key' => 's_' . count($sections), 'title' => $curTitle, 'content' => implode("\n", $curBody)];
                    }
                    $num = $m[1];
                    $headingText = trim($m[2]);
                    $curTitle = (str_contains($num, '.') ? $num : $num . '.') . ' ' . $headingText;
                    $curBody = [];
                } else {
                    $curBody[] = $line;
                }
            }
            if (count($curBody) > 0) {
                $sections[] = ['key' => 's_' . count($sections), 'title' => $curTitle, 'content' => implode("\n", $curBody)];
            }
            return ['sections' => array_slice($sections, 0, 50), 'fullText' => mb_substr($fullText, 0, 60000, 'UTF-8')];
        } finally {
            @unlink($tmp);
        }
    }

    private static function fetchAndParseBinaryDocSpc(string $url): ?array
    {
        $ctx = stream_context_create([
            'http' => [
                'timeout' => 10,
                'user_agent' => 'Vetivo/1.0 (+https://vetivo.cz)',
            ],
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
            ],
        ]);
        $bin = @file_get_contents($url, false, $ctx);
        if ($bin === false || strlen($bin) < 256) {
            return null;
        }
        // Word 97-2003 (.doc) stores Czech Unicode text as UTF-16LE in WordDocument stream
        $utf8 = @mb_convert_encoding($bin, 'UTF-8', 'UTF-16LE');
        if (!is_string($utf8) || $utf8 === '') {
            return null;
        }
        $startPos = false;
        foreach (['SOUHRN ÚDAJŮ', 'PŘÍLOHA I', '1.	NÁZEV', '1. NÁZEV', '1.NÁZEV'] as $needle) {
            $pos = mb_strpos($utf8, $needle, 0, 'UTF-8');
            if ($pos !== false) {
                $startPos = $pos;
                break;
            }
        }
        if ($startPos === false) {
            return null;
        }
        $slice = mb_substr($utf8, $startPos, 45000, 'UTF-8');
        // Stop at binary Word metadata tail (runs of non-Czech/non-printable garbage)
        $slice = str_replace(["\r\n", "\r", "\x07", "\t"], ["\n", "\n", ' ', ' '], $slice);
        $rawLines = explode("\n", $slice);
        $cleanLines = [];
        $garbageStreak = 0;
        foreach ($rawLines as $rawLine) {
            // Strip control chars
            $line = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $rawLine) ?? '';
            $line = trim(preg_replace('/[ ]{2,}/', ' ', $line) ?? $line);
            if ($line === '') {
                continue;
            }
            // Reject lines containing binary CJK/surrogate noise from Word OLE footer
            if (preg_match('/[\x{2400}-\x{FFFF}]/u', $line)) {
                $garbageStreak++;
                if ($garbageStreak >= 3 && count($cleanLines) > 10) {
                    break;
                }
                continue;
            }
            if (!preg_match('/[A-Za-zÁČĎÉĚÍŇÓŘŠŤÚŮÝŽáčďéěíňóřšťúůýž0-9]/u', $line)) {
                continue;
            }
            $garbageStreak = 0;
            $cleanLines[] = $line;
        }
        if (count($cleanLines) < 3) {
            return null;
        }
        $fullText = implode("\n", $cleanLines);
        $sections = [];
        $curTitle = 'Souhrn údajů o přípravku (SPC)';
        $curBody = [];
        foreach ($cleanLines as $line) {
            if (preg_match('/^([1-9](?:\.[0-9]{1,2})?)\.?[ \t]*([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ].{2,110})$/u', $line, $m)) {
                if (count($curBody) > 0) {
                    $sections[] = ['key' => 's_' . count($sections), 'title' => $curTitle, 'content' => implode("\n", $curBody)];
                }
                $num = $m[1];
                $headingText = trim($m[2]);
                $curTitle = (str_contains($num, '.') ? $num : $num . '.') . ' ' . $headingText;
                $curBody = [];
            } else {
                $curBody[] = $line;
            }
        }
        if (count($curBody) > 0) {
            $sections[] = ['key' => 's_' . count($sections), 'title' => $curTitle, 'content' => implode("\n", $curBody)];
        }
        return ['sections' => array_slice($sections, 0, 50), 'fullText' => mb_substr($fullText, 0, 60000, 'UTF-8')];
    }
}
