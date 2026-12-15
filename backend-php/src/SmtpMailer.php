<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

/**
 * Self-contained native PHP SMTP client (zero external dependencies).
 * Supports SSL/TLS (port 465), STARTTLS (port 587), plain SMTP (port 25),
 * AUTH LOGIN, UTF-8 Base64 subjects, and multipart/alternative HTML + plain text emails.
 * Gracefully falls back to PHP mail() if no SMTP host/password is configured.
 */
final class SmtpMailer
{
    public static function resolveConfig(PDO $pdo, string $practiceId, ?array $override = null): array
    {
        $stmt = $pdo->prepare('SELECT settings_json FROM practice_settings WHERE practice_id = ? LIMIT 1');
        $stmt->execute([$practiceId]);
        $saved = Router::parseJson($stmt->fetchColumn() ?: '{}', []);

        $pStmt = $pdo->prepare('SELECT name, email FROM practices WHERE id = ? LIMIT 1');
        $pStmt->execute([$practiceId]);
        $prac = $pStmt->fetch() ?: [];

        $cfg = [
            'host' => trim((string)($saved['smtpHost'] ?? Config::get('smtp_host', ''))),
            'port' => (int)($saved['smtpPort'] ?? Config::get('smtp_port', 587)),
            'encryption' => strtolower(trim((string)($saved['smtpEncryption'] ?? Config::get('smtp_encryption', 'tls')))),
            'login' => trim((string)($saved['smtpLogin'] ?? Config::get('smtp_login', ''))),
            'password' => (string)($saved['smtpPassword'] ?? Config::get('smtp_password', '')),
            'fromName' => trim((string)($saved['smtpFromName'] ?? ($prac['name'] ?? 'Vetivo'))),
            'fromEmail' => trim((string)($saved['smtpFromEmail'] ?? '')),
        ];

        if ($override !== null) {
            if (array_key_exists('smtpHost', $override)) {
                $cfg['host'] = trim((string)$override['smtpHost']);
            }
            if (array_key_exists('smtpPort', $override) && (int)$override['smtpPort'] > 0) {
                $cfg['port'] = (int)$override['smtpPort'];
            }
            if (array_key_exists('smtpEncryption', $override)) {
                $cfg['encryption'] = strtolower(trim((string)$override['smtpEncryption']));
            }
            if (array_key_exists('smtpLogin', $override)) {
                $cfg['login'] = trim((string)$override['smtpLogin']);
            }
            if (isset($override['smtpPassword']) && (string)$override['smtpPassword'] !== '') {
                $cfg['password'] = (string)$override['smtpPassword'];
            }
            if (array_key_exists('smtpFromName', $override)) {
                $cfg['fromName'] = trim((string)$override['smtpFromName']);
            }
            if (array_key_exists('smtpFromEmail', $override)) {
                $cfg['fromEmail'] = trim((string)$override['smtpFromEmail']);
            }
        }

        if ($cfg['fromEmail'] === '') {
            if (filter_var($cfg['login'], FILTER_VALIDATE_EMAIL)) {
                $cfg['fromEmail'] = $cfg['login'];
            } elseif (!empty($prac['email']) && filter_var((string)$prac['email'], FILTER_VALIDATE_EMAIL)) {
                $cfg['fromEmail'] = (string)$prac['email'];
            } else {
                $cfg['fromEmail'] = 'noreply@vetivo.cz';
            }
        }

        if ($cfg['fromName'] === '') {
            $cfg['fromName'] = 'Vetivo';
        }
        if ($cfg['port'] <= 0) {
            $cfg['port'] = $cfg['encryption'] === 'ssl' ? 465 : 587;
        }
        if (!in_array($cfg['encryption'], ['tls', 'ssl', 'none'], true)) {
            $cfg['encryption'] = 'tls';
        }

        return $cfg;
    }

    /**
     * Send an email via configured SMTP or fallback PHP mail().
     *
     * @return array{ok: bool, transport: string, error: ?string}
     */
    public static function send(
        array $cfg,
        string $toEmail,
        string $subject,
        string $htmlBody,
        string $textBody = ''
    ): array {
        $toEmail = trim($toEmail);
        if (!filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
            return ['ok' => false, 'transport' => 'none', 'error' => 'Neplatná cílová e-mailová adresa.'];
        }

        if ($textBody === '') {
            $textBody = trim(html_entity_decode(strip_tags(preg_replace('/<br\s*\/?>/i', "\n", $htmlBody) ?? $htmlBody), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        }

        $host = trim((string)($cfg['host'] ?? ''));
        $password = (string)($cfg['password'] ?? '');
        $login = trim((string)($cfg['login'] ?? ''));

        // Use native SMTP socket if host + credentials are configured
        if ($host !== '' && $login !== '' && $password !== '') {
            return self::sendViaSmtp($cfg, $toEmail, $subject, $htmlBody, $textBody);
        }

        // Graceful fallback to server PHP mail()
        return self::sendViaPhpMail($cfg, $toEmail, $subject, $htmlBody, $textBody);
    }

    public static function wrapHtmlTemplate(string $title, string $bodyHtml, string $practiceName = 'Vetivo'): string
    {
        $esc = static fn(string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $safeTitle = $esc($title);
        $safePractice = $esc($practiceName);

        return '<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            . '<title>' . $safeTitle . '</title></head>'
            . '<body style="margin:0;padding:24px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Inter,Arial,sans-serif;color:#1b1b1b;font-size:15px;line-height:1.6;">'
            . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e3e3e3;border-radius:16px;overflow:hidden;">'
            . '<tr><td style="padding:24px 28px;border-bottom:1px solid #f0f0f0;background:#f7f6fe;">'
            . '<div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#6358de;margin-bottom:4px;">' . $safePractice . '</div>'
            . '<h1 style="margin:0;font-size:20px;line-height:28px;font-weight:600;color:#1b1b1b;">' . $safeTitle . '</h1>'
            . '</td></tr>'
            . '<tr><td style="padding:24px 28px;">' . $bodyHtml . '</td></tr>'
            . '<tr><td style="padding:16px 28px;border-top:1px solid #f0f0f0;font-size:12px;color:#696969;">'
            . 'Odesláno ze systému <strong>Vetivo</strong> · ' . $safePractice
            . '</td></tr></table></body></html>';
    }

    private static function sendViaSmtp(
        array $cfg,
        string $toEmail,
        string $subject,
        string $htmlBody,
        string $textBody
    ): array {
        $host = (string)$cfg['host'];
        $port = (int)$cfg['port'];
        $enc = (string)$cfg['encryption'];
        $login = (string)$cfg['login'];
        $password = (string)$cfg['password'];
        $fromEmail = (string)$cfg['fromEmail'];
        $fromName = (string)$cfg['fromName'];

        $remote = ($enc === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
        $ctx = stream_context_create([
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
                'allow_self_signed' => true,
            ],
        ]);

        $errno = 0;
        $errstr = '';
        $fp = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
        if (!is_resource($fp)) {
            return [
                'ok' => false,
                'transport' => 'smtp',
                'error' => "Nelze se připojit k SMTP serveru {$host}:{$port} ({$errstr} [{$errno}]).",
            ];
        }

        stream_set_timeout($fp, 15);

        try {
            self::expectCode($fp, [220], 'Uvítání SMTP serveru');

            $ehloHost = preg_replace('/[^a-zA-Z0-9.-]/', '', (string)($_SERVER['HTTP_HOST'] ?? 'vetivo.cz')) ?: 'vetivo.cz';
            self::sendCmd($fp, "EHLO {$ehloHost}", [250]);

            if ($enc === 'tls') {
                self::sendCmd($fp, 'STARTTLS', [220]);
                $cryptoMethod = STREAM_CRYPTO_METHOD_TLS_CLIENT;
                if (defined('STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT')) {
                    $cryptoMethod |= STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT;
                }
                if (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT')) {
                    $cryptoMethod |= STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT;
                }
                if (!@stream_socket_enable_crypto($fp, true, $cryptoMethod)) {
                    throw new \RuntimeException('Nepodařilo se navázat šifrované STARTTLS spojení.');
                }
                self::sendCmd($fp, "EHLO {$ehloHost}", [250]);
            }

            // Authenticate via AUTH LOGIN
            self::sendCmd($fp, 'AUTH LOGIN', [334]);
            self::sendCmd($fp, base64_encode($login), [334]);
            self::sendCmd($fp, base64_encode($password), [235]);

            self::sendCmd($fp, "MAIL FROM:<{$fromEmail}>", [250]);
            self::sendCmd($fp, "RCPT TO:<{$toEmail}>", [250, 251]);
            self::sendCmd($fp, 'DATA', [354]);

            $rawMessage = self::buildMimeMessage($fromName, $fromEmail, $toEmail, $subject, $htmlBody, $textBody);
            // Dot-stuffing per RFC 5321
            $normalized = str_replace(["\r\n", "\r"], "\n", $rawMessage);
            $stuffed = preg_replace('/^\./m', '..', $normalized) ?? $normalized;
            $wire = str_replace("\n", "\r\n", $stuffed) . "\r\n.\r\n";

            fwrite($fp, $wire);
            self::expectCode($fp, [250], 'Odeslání obsahu e-mailu');

            @fwrite($fp, "QUIT\r\n");
            fclose($fp);

            return ['ok' => true, 'transport' => 'smtp', 'error' => null];
        } catch (\Throwable $e) {
            @fwrite($fp, "QUIT\r\n");
            @fclose($fp);
            return [
                'ok' => false,
                'transport' => 'smtp',
                'error' => $e->getMessage(),
            ];
        }
    }

    private static function sendViaPhpMail(
        array $cfg,
        string $toEmail,
        string $subject,
        string $htmlBody,
        string $textBody
    ): array {
        $fromEmail = (string)$cfg['fromEmail'];
        $fromName = (string)$cfg['fromName'];
        $boundary = 'vetivo_' . bin2hex(random_bytes(10));

        $headers = [
            'MIME-Version: 1.0',
            'From: ' . self::encodeHeader($fromName) . " <{$fromEmail}>",
            'Reply-To: ' . $fromEmail,
            'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
            'X-Mailer: Vetivo-PHP',
        ];

        $body = "--{$boundary}\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($textBody)) . "\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($htmlBody)) . "\r\n"
            . "--{$boundary}--\r\n";

        $ok = @mail($toEmail, self::encodeHeader($subject), $body, implode("\r\n", $headers));
        if (!$ok) {
            return [
                'ok' => false,
                'transport' => 'mail',
                'error' => 'Odeslání přes lokální serverovou funkci mail() se nezdařilo. Zadejte prosím SMTP server a heslo v Nastavení → SMTP a e-maily.',
            ];
        }

        return ['ok' => true, 'transport' => 'mail', 'error' => null];
    }

    private static function buildMimeMessage(
        string $fromName,
        string $fromEmail,
        string $toEmail,
        string $subject,
        string $htmlBody,
        string $textBody
    ): string {
        $boundary = 'vetivo_' . bin2hex(random_bytes(10));
        $domain = substr(strrchr($fromEmail, '@') ?: '@vetivo.cz', 1) ?: 'vetivo.cz';
        $messageId = '<' . bin2hex(random_bytes(12)) . '@' . $domain . '>';

        $headers = [
            'Date: ' . gmdate('r'),
            'Message-ID: ' . $messageId,
            'From: ' . self::encodeHeader($fromName) . " <{$fromEmail}>",
            'To: <' . $toEmail . '>',
            'Subject: ' . self::encodeHeader($subject),
            'MIME-Version: 1.0',
            'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
            'X-Mailer: Vetivo-SMTP',
        ];

        return implode("\r\n", $headers) . "\r\n\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($textBody)) . "\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($htmlBody)) . "\r\n"
            . "--{$boundary}--\r\n";
    }

    private static function encodeHeader(string $value): string
    {
        $clean = str_replace(["\r", "\n"], ' ', trim($value));
        if ($clean === '') {
            return '';
        }
        return '=?UTF-8?B?' . base64_encode($clean) . '?=';
    }

    /**
     * @param resource $fp
     * @param int[] $allowed
     */
    private static function sendCmd($fp, string $cmd, array $allowed): string
    {
        fwrite($fp, $cmd . "\r\n");
        return self::expectCode($fp, $allowed, strtok($cmd, ' ') ?: 'SMTP');
    }

    /**
     * @param resource $fp
     * @param int[] $allowed
     */
    private static function expectCode($fp, array $allowed, string $step): string
    {
        $response = '';
        $code = 0;
        while (($line = fgets($fp, 1024)) !== false) {
            $response .= $line;
            if (strlen($line) >= 3 && ctype_digit(substr($line, 0, 3))) {
                $code = (int)substr($line, 0, 3);
            }
            if (strlen($line) < 4 || $line[3] !== '-') {
                break;
            }
        }
        if (!in_array($code, $allowed, true)) {
            $detail = trim(preg_replace('/\s+/', ' ', $response) ?? $response);
            throw new \RuntimeException("SMTP chyba ({$step}): {$detail}");
        }
        return $response;
    }
}
