<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class M01Controller
{
    public static function register(Router $router): void
    {
        // Cases
        $router->add('GET', '/api/v1/m01/cases', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');

            if ($s['role'] === 'client_portal') {
                $stmt = $pdo->prepare(
                    'SELECT c.* FROM cases c JOIN patients p ON p.id = c.patient_id
                     WHERE c.practice_id = ? AND p.client_id = ? ORDER BY c.opened_at DESC'
                );
                $stmt->execute([$s['practiceId'], $s['clientId'] ?? '']);
            } else {
                $stmt = $pdo->prepare('SELECT * FROM cases WHERE practice_id = ? ORDER BY opened_at DESC');
                $stmt->execute([$s['practiceId']]);
            }
            Router::json(200, [
                'cases' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'patientId' => (string)$r['patient_id'],
                    'title' => (string)$r['title'],
                    'status' => (string)$r['status'],
                    'openedAt' => (string)$r['opened_at'],
                ], $stmt->fetchAll()),
            ]);
        });

        // Visits list
        $router->add('GET', '/api/v1/m01/visits', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');

            $sql = 'SELECT * FROM visits WHERE practice_id = ?';
            $args = [$s['practiceId']];
            if ($s['role'] === 'client_portal') {
                $sql .= ' AND client_id = ?';
                $args[] = $s['clientId'] ?? '';
            } elseif (!empty($ctx['query']['clientId'])) {
                $sql .= ' AND client_id = ?';
                $args[] = (string)$ctx['query']['clientId'];
            }
            if (!empty($ctx['query']['patientId'])) {
                $sql .= ' AND patient_id = ?';
                $args[] = (string)$ctx['query']['patientId'];
            }
            $sql .= ' ORDER BY visit_date DESC';

            $stmt = $pdo->prepare($sql);
            $stmt->execute($args);
            $rows = $stmt->fetchAll();

            $rxStmt = $pdo->prepare('SELECT * FROM visit_prescriptions WHERE visit_id = ?');
            $visits = [];
            foreach ($rows as $r) {
                $rxStmt->execute([$r['id']]);
                $rxList = $rxStmt->fetchAll();
                $visits[] = self::mapVisit($r, $rxList, $s['role'] === 'client_portal');
            }
            Router::json(200, ['visits' => $visits]);
        });

        // Create visit
        $router->add('POST', '/api/v1/m01/visits', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');

            $b = $ctx['body'];
            $patientId = trim((string)($b['patientId'] ?? ''));
            if ($patientId === '') {
                Router::json(400, ['error' => 'Vyberte pacienta.']);
            }
            $pStmt = $pdo->prepare('SELECT id, client_id FROM patients WHERE id = ? AND practice_id = ? AND is_active = 1');
            $pStmt->execute([$patientId, $s['practiceId']]);
            $patient = $pStmt->fetch();
            if (!$patient) {
                Router::json(404, ['error' => 'Pacient nebyl nalezen.']);
            }

            $id = Router::id('vis');
            $now = Router::nowIso();
            $visitNum = sprintf('NAV-%d-%04d', (int)gmdate('Y'), random_int(1000, 9999));

            $pdo->beginTransaction();
            try {
                $pdo->prepare(
                    'INSERT INTO visits (
                       id, practice_id, visit_number, patient_id, client_id, case_id, visit_date,
                       status, is_surgery, anesthesia_note, anamnesis, clinical_findings,
                       diagnosis_text, therapy_summary, client_instructions, private_notes, created_at
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $id,
                    $s['practiceId'],
                    $visitNum,
                    $patientId,
                    (string)$patient['client_id'],
                    isset($b['caseId']) ? (string)$b['caseId'] : null,
                    (string)($b['visitDate'] ?? $now),
                    (string)($b['status'] ?? 'completed'),
                    !empty($b['isSurgery']) ? 1 : 0,
                    isset($b['anesthesiaNote']) ? (string)$b['anesthesiaNote'] : null,
                    (string)($b['anamnesis'] ?? ''),
                    (string)($b['clinicalFindings'] ?? ''),
                    (string)($b['diagnosisText'] ?? 'Klinické vyšetření'),
                    (string)($b['therapySummary'] ?? ''),
                    (string)($b['clientInstructions'] ?? ''),
                    (string)($b['privateNotes'] ?? ''),
                    $now,
                ]);

                if (is_array($b['prescriptions'] ?? null)) {
                    $rxIns = $pdo->prepare(
                        'INSERT INTO visit_prescriptions (id, visit_id, medicine_name, dosage, frequency, duration, notes, next_review_date, batch_id, quantity)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                    );
                    foreach ($b['prescriptions'] as $rx) {
                        if (!is_array($rx) || empty($rx['medicineName'])) {
                            continue;
                        }
                        $rxIns->execute([
                            Router::id('rx'),
                            $id,
                            (string)$rx['medicineName'],
                            (string)($rx['dosage'] ?? ''),
                            (string)($rx['frequency'] ?? ''),
                            (string)($rx['duration'] ?? ''),
                            $rx['notes'] ?? null,
                            $rx['nextReviewDate'] ?? null,
                            $rx['batchId'] ?? null,
                            isset($rx['quantity']) ? (float)$rx['quantity'] : null,
                        ]);
                    }
                }
                $pdo->commit();
            } catch (\Throwable) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                Router::json(500, ['error' => 'Uložení návštěvy selhalo.']);
            }

            $vStmt = $pdo->prepare('SELECT * FROM visits WHERE id = ?');
            $vStmt->execute([$id]);
            $rxStmt = $pdo->prepare('SELECT * FROM visit_prescriptions WHERE visit_id = ?');
            $rxStmt->execute([$id]);
            Router::json(201, ['visit' => self::mapVisit($vStmt->fetch(), $rxStmt->fetchAll(), false)]);
        });

        // Advice templates
        $router->add('GET', '/api/v1/m01/advice-templates', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $stmt = $pdo->prepare('SELECT * FROM advice_templates WHERE practice_id IS NULL OR practice_id = ? ORDER BY title');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, [
                'templates' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => $r['practice_id'],
                    'title' => (string)$r['title'],
                    'category' => (string)$r['category'],
                    'body' => (string)$r['body'],
                    'targetCategories' => Router::parseJson($r['target_categories_json'] ?? '[]', []),
                    'targetSpeciesCodes' => Router::parseJson($r['target_species_codes_json'] ?? '[]', []),
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('GET', '/api/v1/m01/overdue-reviews', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $today = gmdate('Y-m-d');
            $stmt = $pdo->prepare(
                'SELECT vp.id, vp.medicine_name, vp.next_review_date, v.patient_id, p.name AS patient_name, c.display_name AS client_name
                 FROM visit_prescriptions vp
                 JOIN visits v ON v.id = vp.visit_id
                 JOIN patients p ON p.id = v.patient_id
                 JOIN clients c ON c.id = v.client_id
                 WHERE v.practice_id = ? AND vp.next_review_date IS NOT NULL AND vp.next_review_date <= ?
                 ORDER BY vp.next_review_date'
            );
            $stmt->execute([$s['practiceId'], $today]);
            Router::json(200, [
                'overdue' => array_map(static fn(array $r): array => [
                    'prescriptionId' => (string)$r['id'],
                    'medicineName' => (string)$r['medicine_name'],
                    'nextReviewDate' => (string)$r['next_review_date'],
                    'patientId' => (string)$r['patient_id'],
                    'patientName' => (string)$r['patient_name'],
                    'clientName' => (string)$r['client_name'],
                ], $stmt->fetchAll()),
            ]);
        });

        // Patient photos
        $router->add('GET', '/api/v1/m01/patients/:patientId/photos', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $pid = (string)$ctx['params']['patientId'];
            self::assertPatientAccess($pdo, $s, $pid);
            $stmt = $pdo->prepare('SELECT * FROM patient_photos WHERE practice_id = ? AND patient_id = ? ORDER BY taken_at DESC');
            $stmt->execute([$s['practiceId'], $pid]);
            Router::json(200, [
                'photos' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'patientId' => (string)$r['patient_id'],
                    'visitId' => $r['visit_id'],
                    'caption' => (string)$r['caption'],
                    'dataUrl' => (string)$r['data_url'],
                    'takenAt' => (string)$r['taken_at'],
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('POST', '/api/v1/m01/patients/:patientId/photos', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $pid = (string)$ctx['params']['patientId'];
            self::assertPatientAccess($pdo, $s, $pid);
            $b = $ctx['body'];
            $dataUrl = trim((string)($b['dataUrl'] ?? ''));
            if (preg_match('/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i', $dataUrl) !== 1) {
                Router::json(400, ['error' => 'Povoleny jsou pouze obrázky JPEG, PNG, WEBP nebo GIF.']);
            }
            if (strlen($dataUrl) > 6200000) {
                Router::json(413, ['error' => 'Obrázek přesahuje limit 4,5 MB.']);
            }
            $id = Router::id('pho');
            $now = Router::nowIso();
            $caption = trim((string)($b['caption'] ?? 'Klinická fotografie'));
            $pdo->prepare('INSERT INTO patient_photos (id, practice_id, patient_id, visit_id, caption, data_url, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
                ->execute([$id, $s['practiceId'], $pid, $b['visitId'] ?? null, $caption, $dataUrl, $now]);
            Router::json(201, ['photo' => ['id' => $id, 'practiceId' => $s['practiceId'], 'patientId' => $pid, 'visitId' => $b['visitId'] ?? null, 'caption' => $caption, 'dataUrl' => $dataUrl, 'takenAt' => $now]]);
        });

        $router->add('DELETE', '/api/v1/m01/photos/:photoId', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $stmt = $pdo->prepare('DELETE FROM patient_photos WHERE id = ? AND practice_id = ?');
            $stmt->execute([(string)$ctx['params']['photoId'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        // Patient weights
        $router->add('GET', '/api/v1/m01/patients/:patientId/weights', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $pid = (string)$ctx['params']['patientId'];
            self::assertPatientAccess($pdo, $s, $pid);
            $stmt = $pdo->prepare('SELECT * FROM patient_weights WHERE practice_id = ? AND patient_id = ? ORDER BY measured_at ASC');
            $stmt->execute([$s['practiceId'], $pid]);
            Router::json(200, [
                'weights' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'patientId' => (string)$r['patient_id'],
                    'weightKg' => (float)$r['weight_kg'],
                    'measuredAt' => (string)$r['measured_at'],
                    'note' => $r['note'],
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('POST', '/api/v1/m01/patients/:patientId/weights', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $pid = (string)$ctx['params']['patientId'];
            self::assertPatientAccess($pdo, $s, $pid);
            $w = (float)($ctx['body']['weightKg'] ?? 0);
            if ($w <= 0) {
                Router::json(400, ['error' => 'Hmotnost musí být kladné číslo v kg.']);
            }
            $id = Router::id('wgh');
            $measuredAt = (string)($ctx['body']['measuredAt'] ?? Router::nowIso());
            $note = isset($ctx['body']['note']) ? trim((string)$ctx['body']['note']) : null;
            $pdo->prepare('INSERT INTO patient_weights (id, practice_id, patient_id, weight_kg, measured_at, note) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$id, $s['practiceId'], $pid, $w, $measuredAt, $note]);
            Router::json(201, ['weight' => ['id' => $id, 'practiceId' => $s['practiceId'], 'patientId' => $pid, 'weightKg' => $w, 'measuredAt' => $measuredAt, 'note' => $note]]);
        });

        $router->add('DELETE', '/api/v1/m01/weights/:weightId', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $pdo->prepare('DELETE FROM patient_weights WHERE id = ? AND practice_id = ?')->execute([(string)$ctx['params']['weightId'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        // Vaccinations
        $router->add('GET', '/api/v1/m01/vaccinations', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $sql = 'SELECT pv.*, p.name AS patient_name, p.species_name, c.display_name AS client_name, c.phone AS client_phone, c.email AS client_email
                    FROM patient_vaccinations pv
                    JOIN patients p ON p.id = pv.patient_id
                    JOIN clients c ON c.id = p.client_id
                    WHERE pv.practice_id = ?';
            $args = [$s['practiceId']];
            if ($s['role'] === 'client_portal') {
                $sql .= ' AND p.client_id = ?';
                $args[] = $s['clientId'] ?? '';
            }
            $sql .= ' ORDER BY pv.next_due_date ASC';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($args);
            Router::json(200, [
                'vaccinations' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'patientId' => (string)$r['patient_id'],
                    'patientName' => (string)$r['patient_name'],
                    'speciesName' => (string)$r['species_name'],
                    'clientName' => (string)$r['client_name'],
                    'clientPhone' => (string)$r['client_phone'],
                    'clientEmail' => $r['client_email'],
                    'vaccineName' => (string)$r['vaccine_name'],
                    'batchNumber' => $r['batch_number'],
                    'appliedAt' => (string)$r['applied_at'],
                    'nextDueDate' => (string)$r['next_due_date'],
                    'reminderSentAt' => $r['reminder_sent_at'],
                    'notes' => $r['notes'],
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('POST', '/api/v1/m01/vaccinations', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $b = $ctx['body'];
            $pid = trim((string)($b['patientId'] ?? ''));
            $vacName = trim((string)($b['vaccineName'] ?? ''));
            $nextDue = trim((string)($b['nextDueDate'] ?? ''));
            if ($pid === '' || $vacName === '' || $nextDue === '') {
                Router::json(400, ['error' => 'Vyberte pacienta, vakcínu a datum přeočkování.']);
            }
            self::assertPatientAccess($pdo, $s, $pid);
            $id = Router::id('vac');
            $applied = (string)($b['appliedAt'] ?? gmdate('Y-m-d'));
            $pdo->prepare(
                'INSERT INTO patient_vaccinations (id, practice_id, patient_id, vaccine_name, batch_number, applied_at, next_due_date, notes)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$id, $s['practiceId'], $pid, $vacName, $b['batchNumber'] ?? null, $applied, $nextDue, $b['notes'] ?? null]);
            Router::json(201, ['vaccination' => ['id' => $id, 'patientId' => $pid, 'vaccineName' => $vacName, 'appliedAt' => $applied, 'nextDueDate' => $nextDue]]);
        });

        $remindHandler = static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M01');
            $now = Router::nowIso();
            $pdo->prepare('UPDATE patient_vaccinations SET reminder_sent_at = ? WHERE id = ? AND practice_id = ?')
                ->execute([$now, (string)$ctx['params']['id'], $s['practiceId']]);
            Router::json(200, ['ok' => true, 'reminderSentAt' => $now]);
        };
        $router->add('PATCH', '/api/v1/m01/vaccinations/:id/remind', $remindHandler);
        $router->add('POST', '/api/v1/m01/vaccinations/:id/remind', $remindHandler);
    }

    private static function assertPatientAccess(PDO $pdo, array $s, string $patientId): void
    {
        $stmt = $pdo->prepare('SELECT id, client_id FROM patients WHERE id = ? AND practice_id = ? AND is_active = 1');
        $stmt->execute([$patientId, $s['practiceId']]);
        $row = $stmt->fetch();
        if (!$row) {
            Router::json(404, ['error' => 'Pacient nebyl nalezen.']);
        }
        if ($s['role'] === 'client_portal' && $row['client_id'] !== $s['clientId']) {
            Router::json(403, ['error' => 'Nemáte oprávnění k tomuto pacientovi.']);
        }
    }

    private static function mapVisit(array $r, array $rxRows, bool $hidePrivate): array
    {
        return [
            'id' => (string)$r['id'],
            'practiceId' => (string)$r['practice_id'],
            'visitNumber' => (string)$r['visit_number'],
            'patientId' => (string)$r['patient_id'],
            'clientId' => (string)$r['client_id'],
            'caseId' => $r['case_id'],
            'visitDate' => (string)$r['visit_date'],
            'status' => (string)$r['status'],
            'isSurgery' => ((int)$r['is_surgery']) === 1,
            'anesthesiaNote' => $r['anesthesia_note'],
            'anamnesis' => (string)$r['anamnesis'],
            'clinicalFindings' => (string)$r['clinical_findings'],
            'diagnosisText' => (string)$r['diagnosis_text'],
            'therapySummary' => (string)$r['therapy_summary'],
            'clientInstructions' => (string)$r['client_instructions'],
            'privateNotes' => $hidePrivate ? '' : (string)$r['private_notes'],
            'prescriptions' => array_map(static fn(array $x): array => [
                'id' => (string)$x['id'],
                'medicineName' => (string)$x['medicine_name'],
                'dosage' => (string)$x['dosage'],
                'frequency' => (string)$x['frequency'],
                'duration' => (string)$x['duration'],
                'notes' => $x['notes'],
                'nextReviewDate' => $x['next_review_date'],
                'batchId' => $x['batch_id'],
                'quantity' => $x['quantity'] !== null ? (float)$x['quantity'] : null,
            ], $rxRows),
            'createdAt' => (string)$r['created_at'],
        ];
    }
}
