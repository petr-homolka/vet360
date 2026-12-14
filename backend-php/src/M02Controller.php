<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class M02Controller
{
    private const DEFAULT_SYSTEM_CALENDARS = [
        ['id' => 'vet_work', 'name' => 'Pracovní výjezdy', 'color' => '#6358de', 'bg' => '#efeefc'],
        ['id' => 'personal', 'name' => 'Soukromé události', 'color' => '#d97706', 'bg' => '#fef3c7'],
        ['id' => 'tasks', 'name' => 'Úkoly a připomínky', 'color' => '#0b996f', 'bg' => '#effaf7'],
        ['id' => 'team', 'name' => 'Tým a kolegové', 'color' => '#3b82f6', 'bg' => '#eff6ff'],
        ['id' => 'patient_timeline', 'name' => 'Pacienti a lhůty', 'color' => '#0f766e', 'bg' => '#e8fedf'],
        ['id' => 'client_portal', 'name' => 'Klientský portál', 'color' => '#8b5cf6', 'bg' => '#f5f3ff'],
        ['id' => 'inventory_expiry', 'name' => 'Sklad a expirace', 'color' => '#ea580c', 'bg' => '#fff4f0'],
        ['id' => 'legislation', 'name' => 'Legislativa a STK', 'color' => '#cf1a3b', 'bg' => '#ffecee'],
        ['id' => 'mailorder', 'name' => 'Opakované zásilky', 'color' => '#14b8a6', 'bg' => '#f0fdfa'],
        ['id' => 'hospitalization', 'name' => 'Hospitalizace', 'color' => '#64748b', 'bg' => '#f1f5f9'],
    ];

    public static function register(Router $router): void
    {
        // Business hours
        $router->add('GET', '/api/v1/m02/business-hours', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $stmt = $pdo->prepare('SELECT * FROM business_hours WHERE practice_id = ? ORDER BY day_of_week');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, ['hours' => array_map([self::class, 'mapHour'], $stmt->fetchAll())]);
        });

        $saveHoursHandler = static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $hours = $ctx['body']['hours'] ?? [];
            if (!is_array($hours)) {
                Router::json(400, ['error' => 'Neplatný formát pracovní doby.']);
            }
            $stmt = $pdo->prepare(
                'INSERT INTO business_hours (practice_id, day_of_week, is_open, start_time, end_time)
                 VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE is_open = VALUES(is_open), start_time = VALUES(start_time), end_time = VALUES(end_time)'
            );
            foreach ($hours as $h) {
                if (!is_array($h) || !isset($h['dayOfWeek'])) {
                    continue;
                }
                $stmt->execute([
                    $s['practiceId'],
                    (int)$h['dayOfWeek'],
                    !empty($h['isOpen']) ? 1 : 0,
                    (string)($h['startTime'] ?? '08:00'),
                    (string)($h['endTime'] ?? '17:00'),
                ]);
            }
            $res = $pdo->prepare('SELECT * FROM business_hours WHERE practice_id = ? ORDER BY day_of_week');
            $res->execute([$s['practiceId']]);
            Router::json(200, ['hours' => array_map([self::class, 'mapHour'], $res->fetchAll())]);
        };
        $router->add('PATCH', '/api/v1/m02/business-hours', $saveHoursHandler);
        $router->add('PUT', '/api/v1/m02/business-hours', $saveHoursHandler);

        // Unavailable dates
        $router->add('GET', '/api/v1/m02/unavailable', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $stmt = $pdo->prepare('SELECT * FROM unavailable_dates WHERE practice_id = ? ORDER BY start_date');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, [
                'unavailable' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'startDate' => (string)$r['start_date'],
                    'endDate' => (string)$r['end_date'],
                    'reason' => (string)$r['reason'],
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('POST', '/api/v1/m02/unavailable', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $b = $ctx['body'];
            $id = Router::id('unav');
            $pdo->prepare('INSERT INTO unavailable_dates (id, practice_id, start_date, end_date, reason) VALUES (?, ?, ?, ?, ?)')
                ->execute([$id, $s['practiceId'], (string)($b['startDate'] ?? ''), (string)($b['endDate'] ?? ''), (string)($b['reason'] ?? 'Nedostupnost')]);
            Router::json(201, ['item' => ['id' => $id, 'startDate' => $b['startDate'] ?? '', 'endDate' => $b['endDate'] ?? '', 'reason' => $b['reason'] ?? '']]);
        });

        $router->add('DELETE', '/api/v1/m02/unavailable/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $pdo->prepare('DELETE FROM unavailable_dates WHERE id = ? AND practice_id = ?')->execute([(string)$ctx['params']['id'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        // Visit requests
        $router->add('GET', '/api/v1/m02/visit-requests', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            if ($s['role'] === 'client_portal') {
                $stmt = $pdo->prepare('SELECT * FROM visit_requests WHERE practice_id = ? AND client_id = ? ORDER BY created_at DESC');
                $stmt->execute([$s['practiceId'], $s['clientId'] ?? '']);
            } else {
                $stmt = $pdo->prepare('SELECT * FROM visit_requests WHERE practice_id = ? ORDER BY created_at DESC');
                $stmt->execute([$s['practiceId']]);
            }
            Router::json(200, [
                'requests' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'clientId' => (string)$r['client_id'],
                    'patientId' => $r['patient_id'],
                    'preferredDate' => (string)$r['preferred_date'],
                    'priority' => (string)$r['priority'],
                    'reason' => (string)$r['reason'],
                    'status' => (string)$r['status'],
                    'vetNote' => $r['vet_note'],
                    'scheduledStartAt' => $r['scheduled_start_at'],
                    'createdAt' => (string)$r['created_at'],
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('POST', '/api/v1/m02/visit-requests', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $b = $ctx['body'];
            $clientId = $s['role'] === 'client_portal' ? (string)($s['clientId'] ?? '') : trim((string)($b['clientId'] ?? ''));
            $reason = trim((string)($b['reason'] ?? ''));
            if ($clientId === '' || $reason === '') {
                Router::json(400, ['error' => 'Klient a důvod návštěvy jsou povinné.']);
            }
            $id = Router::id('vreq');
            $now = Router::nowIso();
            $pref = (string)($b['preferredDate'] ?? gmdate('Y-m-d'));
            $prio = (string)($b['priority'] ?? 'normal');
            $pdo->prepare(
                'INSERT INTO visit_requests (id, practice_id, client_id, patient_id, preferred_date, priority, reason, status, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$id, $s['practiceId'], $clientId, $b['patientId'] ?? null, $pref, $prio, $reason, 'pending', $now]);
            Router::json(201, ['request' => ['id' => $id, 'clientId' => $clientId, 'preferredDate' => $pref, 'priority' => $prio, 'reason' => $reason, 'status' => 'pending', 'createdAt' => $now]]);
        });

        $router->add('PATCH', '/api/v1/m02/visit-requests/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $id = (string)$ctx['params']['id'];
            $status = (string)($ctx['body']['status'] ?? 'approved');
            $vetNote = $ctx['body']['vetNote'] ?? null;
            $pdo->prepare('UPDATE visit_requests SET status = ?, vet_note = COALESCE(?, vet_note) WHERE id = ? AND practice_id = ?')
                ->execute([$status, $vetNote, $id, $s['practiceId']]);
            Router::json(200, ['ok' => true, 'status' => $status]);
        });

        // Calendars (merged defaults + custom)
        $router->add('GET', '/api/v1/m02/calendars', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $stmt = $pdo->prepare('SELECT * FROM custom_calendars WHERE practice_id = ? ORDER BY is_system DESC, name');
            $stmt->execute([$s['practiceId']]);
            $rows = $stmt->fetchAll();
            $byId = [];
            foreach ($rows as $r) {
                $byId[(string)$r['id']] = [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'name' => (string)$r['name'],
                    'color' => (string)$r['color'],
                    'bg' => (string)$r['bg'],
                    'isSystem' => ((int)$r['is_system']) === 1,
                    'hidden' => ((int)$r['hidden']) === 1,
                ];
            }
            $result = [];
            foreach (self::DEFAULT_SYSTEM_CALENDARS as $def) {
                $result[] = $byId[$def['id']] ?? [
                    'id' => $def['id'],
                    'practiceId' => $s['practiceId'],
                    'name' => $def['name'],
                    'color' => $def['color'],
                    'bg' => $def['bg'],
                    'isSystem' => true,
                    'hidden' => false,
                ];
                unset($byId[$def['id']]);
            }
            foreach ($byId as $custom) {
                $result[] = $custom;
            }
            Router::json(200, ['calendars' => $result]);
        });

        $router->add('POST', '/api/v1/m02/calendars', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $b = $ctx['body'];
            $name = trim((string)($b['name'] ?? ''));
            if ($name === '') {
                Router::json(400, ['error' => 'Název kalendáře je povinný.']);
            }
            $id = Router::id('cal');
            $color = (string)($b['color'] ?? '#6358de');
            $bg = (string)($b['bg'] ?? '#efeefc');
            $pdo->prepare('INSERT INTO custom_calendars (id, practice_id, name, color, bg, is_system, hidden, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?)')
                ->execute([$id, $s['practiceId'], $name, $color, $bg, Router::nowIso()]);
            Router::json(201, ['calendar' => ['id' => $id, 'practiceId' => $s['practiceId'], 'name' => $name, 'color' => $color, 'bg' => $bg, 'isSystem' => false, 'hidden' => false]]);
        });

        $router->add('PATCH', '/api/v1/m02/calendars/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $id = (string)$ctx['params']['id'];
            $b = $ctx['body'];
            $now = Router::nowIso();
            $stmt = $pdo->prepare('SELECT * FROM custom_calendars WHERE id = ? AND practice_id = ?');
            $stmt->execute([$id, $s['practiceId']]);
            $cur = $stmt->fetch();
            if ($cur) {
                $pdo->prepare('UPDATE custom_calendars SET name = ?, color = ?, bg = ?, hidden = ?, updated_at = ? WHERE id = ? AND practice_id = ?')
                    ->execute([
                        (string)($b['name'] ?? $cur['name']),
                        (string)($b['color'] ?? $cur['color']),
                        (string)($b['bg'] ?? $cur['bg']),
                        array_key_exists('hidden', $b) ? (!empty($b['hidden']) ? 1 : 0) : (int)$cur['hidden'],
                        $now,
                        $id,
                        $s['practiceId'],
                    ]);
            } else {
                $pdo->prepare('INSERT INTO custom_calendars (id, practice_id, name, color, bg, is_system, hidden, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
                    ->execute([
                        $id,
                        $s['practiceId'],
                        (string)($b['name'] ?? $id),
                        (string)($b['color'] ?? '#6358de'),
                        (string)($b['bg'] ?? '#efeefc'),
                        !empty($b['hidden']) ? 1 : 0,
                        $now,
                    ]);
            }
            Router::json(200, ['ok' => true]);
        });

        $router->add('DELETE', '/api/v1/m02/calendars/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $pdo->prepare('DELETE FROM custom_calendars WHERE id = ? AND practice_id = ? AND is_system = 0')
                ->execute([(string)$ctx['params']['id'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        // M02 event creation alias
        $router->add('POST', '/api/v1/m02/events', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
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
                trim((string)($b['title'] ?? 'Výjezd')),
                $b['description'] ?? null,
                (string)($b['startAt'] ?? $now),
                (string)($b['endAt'] ?? $now),
                !empty($b['allDay']) ? 1 : 0,
                $b['clientId'] ?? null,
                $b['patientId'] ?? null,
                $b['locationId'] ?? null,
                $s['userId'],
                $b['priority'] ?? 'normal',
                (string)($b['status'] ?? 'scheduled'),
                (string)($b['eventKind'] ?? 'field_visit'),
                !empty($b['includeInRoute']) ? 1 : 0,
                $b['address'] ?? null,
                isset($b['gpsLat']) ? (float)$b['gpsLat'] : null,
                isset($b['gpsLng']) ? (float)$b['gpsLng'] : null,
                !empty($b['isPrivate']) ? 1 : 0,
                0,
                'vet360',
                $now,
            ]);
            $stmt = $pdo->prepare('SELECT * FROM calendar_events WHERE id = ?');
            $stmt->execute([$id]);
            Router::json(201, ['event' => CoreController::mapCalendarEvent($stmt->fetch())]);
        });

        // Route optimizer supporting both explicit stops or daily events query
        $router->add('POST', '/api/v1/m02/optimize-route', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $b = $ctx['body'];
            $stops = is_array($b['stops'] ?? null) ? $b['stops'] : [];

            if (count($stops) === 0 && !empty($b['date'])) {
                $date = substr((string)$b['date'], 0, 10);
                $stmt = $pdo->prepare(
                    "SELECT id, title, address, gps_lat, gps_lng, client_id, patient_id
                     FROM calendar_events
                     WHERE practice_id = ? AND LEFT(start_at, 10) = ? AND status != 'cancelled' AND gps_lat IS NOT NULL AND gps_lng IS NOT NULL"
                );
                $stmt->execute([$s['practiceId'], $date]);
                foreach ($stmt->fetchAll() as $ev) {
                    $stops[] = [
                        'id' => (string)$ev['id'],
                        'label' => (string)$ev['title'],
                        'address' => (string)($ev['address'] ?? ''),
                        'lat' => (float)$ev['gps_lat'],
                        'lng' => (float)$ev['gps_lng'],
                        'clientId' => $ev['client_id'],
                        'patientId' => $ev['patient_id'],
                    ];
                }
            }

            if (count($stops) === 0) {
                Router::json(200, ['stops' => [], 'orderedStops' => [], 'alternatives' => [], 'totalDistanceKm' => 0, 'estimatedDriveMinutes' => 0, 'provider' => 'offline-nearest']);
            }

            $remaining = array_values($stops);
            $ordered = [];
            $curLat = (float)($remaining[0]['lat'] ?? 50.0755);
            $curLng = (float)($remaining[0]['lng'] ?? 14.4378);
            $totalKm = 0.0;

            while (count($remaining) > 0) {
                $bestIdx = 0;
                $bestDist = INF;
                foreach ($remaining as $idx => $st) {
                    $dist = self::haversineKm($curLat, $curLng, (float)($st['lat'] ?? $curLat), (float)($st['lng'] ?? $curLng));
                    if ($dist < $bestDist) {
                        $bestDist = $dist;
                        $bestIdx = $idx;
                    }
                }
                $picked = array_splice($remaining, $bestIdx, 1)[0];
                if (count($ordered) > 0 && is_finite($bestDist)) {
                    $totalKm += $bestDist;
                }
                $curLat = (float)($picked['lat'] ?? $curLat);
                $curLng = (float)($picked['lng'] ?? $curLng);
                $ordered[] = $picked;
            }
            Router::json(200, [
                'stops' => $ordered,
                'orderedStops' => $ordered,
                'alternatives' => [],
                'totalDistanceKm' => round($totalKm, 1),
                'estimatedDriveMinutes' => (int)round(($totalKm / 55.0) * 60),
                'provider' => 'offline-nearest',
            ]);
        });

        // ICS Feed export
        $router->add('GET', '/api/v1/m02/calendar.ics', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $stmt = $pdo->prepare('SELECT * FROM calendar_events WHERE practice_id = ? AND is_private = 0 ORDER BY start_at ASC LIMIT 250');
            $stmt->execute([$s['practiceId']]);
            $lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vetivo//Calendar//CS'];
            foreach ($stmt->fetchAll() as $r) {
                $dtStart = gmdate('Ymd\THis\Z', strtotime((string)$r['start_at']) ?: time());
                $dtEnd = gmdate('Ymd\THis\Z', strtotime((string)$r['end_at']) ?: time());
                $lines[] = 'BEGIN:VEVENT';
                $lines[] = 'UID:' . $r['id'] . '@vet360.cz';
                $lines[] = 'DTSTART:' . $dtStart;
                $lines[] = 'DTEND:' . $dtEnd;
                $lines[] = 'SUMMARY:' . str_replace(["\r", "\n"], ' ', (string)$r['title']);
                $lines[] = 'END:VEVENT';
            }
            $lines[] = 'END:VCALENDAR';
            Router::json(200, ['ics' => implode("\r\n", $lines)]);
        });

        // Google Calendar Sync Config
        $router->add('GET', '/api/v1/m02/google-sync', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $stmt = $pdo->prepare('SELECT * FROM calendar_sync_configs WHERE practice_id = ?');
            $stmt->execute([$s['practiceId']]);
            $row = $stmt->fetch();
            $cfg = Router::parseJson($row['config_json'] ?? '{}', []);
            Router::json(200, [
                'config' => array_merge(['enabled' => false, 'direction' => 'two_way', 'includePrivate' => false], $cfg),
                'feedBasePath' => '/api/v1/m02/calendar.ics',
            ]);
        });

        $router->add('PATCH', '/api/v1/m02/google-sync', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAdmin($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M02');
            $now = Router::nowIso();
            $token = bin2hex(random_bytes(16));
            $json = json_encode($ctx['body'], JSON_UNESCAPED_UNICODE);
            $pdo->prepare(
                'INSERT INTO calendar_sync_configs (practice_id, feed_token, config_json, updated_at)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE config_json = VALUES(config_json), updated_at = VALUES(updated_at)'
            )->execute([$s['practiceId'], $token, $json, $now]);
            Router::json(200, ['config' => $ctx['body'], 'feedBasePath' => '/api/v1/m02/calendar.ics']);
        });
    }

    private static function mapHour(array $r): array
    {
        return [
            'practiceId' => (string)$r['practice_id'],
            'dayOfWeek' => (int)$r['day_of_week'],
            'isOpen' => ((int)$r['is_open']) === 1,
            'startTime' => (string)$r['start_time'],
            'endTime' => (string)$r['end_time'],
        ];
    }

    private static function haversineKm(float $lat1, float $lon1, float $lat2, float $lon2): float
    {
        $r = 6371.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLon = deg2rad($lon2 - $lon1);
        $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * (sin($dLon / 2) ** 2);
        return $r * 2 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a)));
    }
}
