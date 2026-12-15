<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class M03Controller
{
    public static function register(Router $router): void
    {
        $router->add('GET', '/api/v1/m03/batches', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $stmt = $pdo->prepare('SELECT * FROM medication_batches WHERE practice_id = ? AND is_active = 1 ORDER BY expiration_date ASC');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, ['batches' => array_map([self::class, 'mapBatch'], $stmt->fetchAll())]);
        });

        $router->add('POST', '/api/v1/m03/batches', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $b = $ctx['body'];
            $medName = trim((string)($b['medicationName'] ?? ''));
            $batchNum = trim((string)($b['batchNumber'] ?? ''));
            $locId = trim((string)($b['locationId'] ?? ''));
            if ($medName === '' || $batchNum === '' || $locId === '') {
                Router::json(400, ['error' => 'Název léčiva, šarže a lokalita jsou povinné.']);
            }
            $id = Router::id('bat');
            $now = Router::nowIso();
            $qty = (float)($b['stockQty'] ?? 0);

            $pdo->prepare(
                'INSERT INTO medication_batches (
                   id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id,
                   medication_name, active_substance, batch_number, expiration_date, opened_at,
                   opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net,
                   document_ref, notes, is_active, food_producing_allowed,
                   default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs,
                   target_species_json, supplier_name, is_controlled_substance, received_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $id,
                $s['practiceId'],
                $locId,
                (string)($b['itemCategory'] ?? 'MEDICATION'),
                $b['catalogItemId'] ?? null,
                $b['uskvblPreparationId'] ?? null,
                $medName,
                $b['activeSubstance'] ?? null,
                $batchNum,
                (string)($b['expirationDate'] ?? '2028-12-31'),
                $b['openedAt'] ?? null,
                isset($b['openedShelfLifeDays']) ? (int)$b['openedShelfLifeDays'] : null,
                $qty,
                (float)($b['minStockQty'] ?? 5),
                (string)($b['unit'] ?? 'ml'),
                isset($b['purchasePriceNet']) ? (float)$b['purchasePriceNet'] : null,
                $b['documentRef'] ?? null,
                $b['notes'] ?? null,
                !empty($b['foodProducingAllowed']) ? 1 : 0,
                (int)($b['defaultWithdrawalDaysMeat'] ?? 0),
                (int)($b['defaultWithdrawalDaysMilk'] ?? 0),
                (int)($b['defaultWithdrawalDaysEggs'] ?? 0),
                json_encode(is_array($b['targetSpecies'] ?? null) ? $b['targetSpecies'] : [], JSON_UNESCAPED_UNICODE),
                $b['supplierName'] ?? null,
                !empty($b['isControlledSubstance']) ? 1 : 0,
                $now,
            ]);

            $pdo->prepare(
                'INSERT INTO stock_movements (id, practice_id, batch_id, movement_type, to_location_id, quantity, actor_name, note, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([Router::id('mov'), $s['practiceId'], $id, 'receipt', $locId, $qty, $s['fullName'], 'Příjem šarže', $now]);

            $stmt = $pdo->prepare('SELECT * FROM medication_batches WHERE id = ?');
            $stmt->execute([$id]);
            Router::json(201, ['batch' => self::mapBatch($stmt->fetch())]);
        });

        $router->add('PATCH', '/api/v1/m03/batches/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $id = (string)$ctx['params']['id'];
            $stmt = $pdo->prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1');
            $stmt->execute([$id, $s['practiceId']]);
            $cur = $stmt->fetch();
            if (!$cur) {
                Router::json(404, ['error' => 'Šarže nebyla nalezena.']);
            }
            $b = $ctx['body'];
            $pdo->prepare(
                'UPDATE medication_batches SET
                   medication_name = ?, batch_number = ?, expiration_date = ?, stock_qty = ?, min_stock_qty = ?,
                   unit = ?, purchase_price_net = ?, is_controlled_substance = ?, notes = ?
                 WHERE id = ? AND practice_id = ?'
            )->execute([
                trim((string)($b['medicationName'] ?? $cur['medication_name'])),
                trim((string)($b['batchNumber'] ?? $cur['batch_number'])),
                (string)($b['expirationDate'] ?? $cur['expiration_date']),
                array_key_exists('stockQty', $b) ? (float)$b['stockQty'] : (float)$cur['stock_qty'],
                array_key_exists('minStockQty', $b) ? (float)$b['minStockQty'] : (float)$cur['min_stock_qty'],
                (string)($b['unit'] ?? $cur['unit']),
                array_key_exists('purchasePriceNet', $b) ? ($b['purchasePriceNet'] !== null ? (float)$b['purchasePriceNet'] : null) : $cur['purchase_price_net'],
                array_key_exists('isControlledSubstance', $b) ? (!empty($b['isControlledSubstance']) ? 1 : 0) : (int)$cur['is_controlled_substance'],
                array_key_exists('notes', $b) ? $b['notes'] : $cur['notes'],
                $id,
                $s['practiceId'],
            ]);
            $stmt->execute([$id, $s['practiceId']]);
            Router::json(200, ['batch' => self::mapBatch($stmt->fetch())]);
        });

        $router->add('DELETE', '/api/v1/m03/batches/:id', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $pdo->prepare('UPDATE medication_batches SET is_active = 0 WHERE id = ? AND practice_id = ?')
                ->execute([(string)$ctx['params']['id'], $s['practiceId']]);
            Router::json(200, ['ok' => true]);
        });

        $router->add('POST', '/api/v1/m03/dispense', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $b = $ctx['body'];
            $batchId = (string)($b['batchId'] ?? '');
            $patientId = (string)($b['patientId'] ?? '');
            $qty = (float)($b['quantity'] ?? 0);
            if ($batchId === '' || $patientId === '' || $qty <= 0) {
                Router::json(400, ['error' => 'Zadejte šarži, pacienta a kladné množství.']);
            }
            $patCheck = $pdo->prepare('SELECT id FROM patients WHERE id = ? AND practice_id = ? AND is_active = 1');
            $patCheck->execute([$patientId, $s['practiceId']]);
            if (!$patCheck->fetch()) {
                Router::json(404, ['error' => 'Zvolený pacient nebyl v této praxi nalezen.']);
            }
            $pdo->beginTransaction();
            try {
                $bStmt = $pdo->prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1 FOR UPDATE');
                $bStmt->execute([$batchId, $s['practiceId']]);
                $batch = $bStmt->fetch();
                if (!$batch || (float)$batch['stock_qty'] < $qty) {
                    $pdo->rollBack();
                    Router::json(400, ['error' => 'Nedostatečný stav šarže na skladě.']);
                }
                $pdo->prepare('UPDATE medication_batches SET stock_qty = stock_qty - ? WHERE id = ?')->execute([$qty, $batchId]);
                $now = Router::nowIso();
                $pdo->prepare(
                    'INSERT INTO stock_movements (id, practice_id, batch_id, movement_type, from_location_id, quantity, actor_name, note, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([Router::id('mov'), $s['practiceId'], $batchId, 'dispense', $batch['location_id'], $qty, $s['fullName'], 'Výdej pacientovi', $now]);
                $pdo->prepare(
                    'INSERT INTO medication_ledger (id, practice_id, patient_id, visit_id, batch_id, medication_name, batch_number, quantity, unit, is_off_label, off_label_justification, recorded_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    Router::id('led'),
                    $s['practiceId'],
                    $patientId,
                    $b['visitId'] ?? null,
                    $batchId,
                    $batch['medication_name'],
                    $batch['batch_number'],
                    $qty,
                    $batch['unit'],
                    !empty($b['isOffLabel']) ? 1 : 0,
                    $b['offLabelJustification'] ?? null,
                    $now,
                ]);
                $pdo->commit();
                Router::json(200, ['ok' => true]);
            } catch (\Throwable) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                Router::json(500, ['error' => 'Výdej léčiva selhal.']);
            }
        });

        $router->add('POST', '/api/v1/m03/transfer', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $b = $ctx['body'];
            $batchId = (string)($b['batchId'] ?? '');
            $toLoc = (string)($b['toLocationId'] ?? '');
            $qty = (float)($b['quantity'] ?? 0);
            if ($batchId === '' || $toLoc === '' || $qty <= 0) {
                Router::json(400, ['error' => 'Vyplňte šarži, cílovou lokalitu a množství.']);
            }
            $locCheck = $pdo->prepare('SELECT id FROM locations WHERE id = ? AND practice_id = ? AND is_active = 1');
            $locCheck->execute([$toLoc, $s['practiceId']]);
            if (!$locCheck->fetch()) {
                Router::json(404, ['error' => 'Cílová lokalita nebyla v této praxi nalezena.']);
            }
            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1 FOR UPDATE');
                $stmt->execute([$batchId, $s['practiceId']]);
                $src = $stmt->fetch();
                if (!$src || (float)$src['stock_qty'] < $qty) {
                    $pdo->rollBack();
                    Router::json(400, ['error' => 'Nedostatečný stav šarže k převodu.']);
                }
                $pdo->prepare('UPDATE medication_batches SET stock_qty = stock_qty - ? WHERE id = ?')->execute([$qty, $batchId]);
                $now = Router::nowIso();
                $newId = Router::id('bat');
                $pdo->prepare(
                    'INSERT INTO medication_batches (
                       id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id,
                       medication_name, active_substance, batch_number, expiration_date, stock_qty, min_stock_qty,
                       unit, purchase_price_net, food_producing_allowed, default_withdrawal_days_meat,
                       default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json,
                       supplier_name, is_controlled_substance, received_at
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $newId,
                    $s['practiceId'],
                    $toLoc,
                    $src['item_category'],
                    $src['catalog_item_id'],
                    $src['uskvbl_preparation_id'],
                    $src['medication_name'],
                    $src['active_substance'],
                    $src['batch_number'],
                    $src['expiration_date'],
                    $qty,
                    $src['min_stock_qty'],
                    $src['unit'],
                    $src['purchase_price_net'],
                    $src['food_producing_allowed'],
                    $src['default_withdrawal_days_meat'],
                    $src['default_withdrawal_days_milk'],
                    $src['default_withdrawal_days_eggs'],
                    $src['target_species_json'],
                    $src['supplier_name'],
                    $src['is_controlled_substance'],
                    $now,
                ]);
                $pdo->prepare(
                    'INSERT INTO stock_movements (id, practice_id, batch_id, movement_type, from_location_id, to_location_id, quantity, actor_name, note, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([Router::id('mov'), $s['practiceId'], $batchId, 'transfer', $src['location_id'], $toLoc, $qty, $s['fullName'], (string)($b['note'] ?? 'Převod do vozu'), $now]);
                $pdo->commit();
                Router::json(200, ['ok' => true, 'transferredBatchId' => $newId]);
            } catch (\Throwable) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                Router::json(500, ['error' => 'Převod šarže selhal.']);
            }
        });

        $router->add('POST', '/api/v1/m03/write-off', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $b = $ctx['body'];
            $batchId = (string)($b['batchId'] ?? '');
            $qty = (float)($b['quantity'] ?? 0);
            if ($batchId === '' || $qty <= 0) {
                Router::json(400, ['error' => 'Zadejte šarži a množství k odpisu.']);
            }
            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1 FOR UPDATE');
                $stmt->execute([$batchId, $s['practiceId']]);
                $src = $stmt->fetch();
                if (!$src || (float)$src['stock_qty'] < $qty) {
                    $pdo->rollBack();
                    Router::json(400, ['error' => 'Nedostatečný stav šarže k odpisu.']);
                }
                $pdo->prepare('UPDATE medication_batches SET stock_qty = stock_qty - ? WHERE id = ?')->execute([$qty, $batchId]);
                $pdo->prepare(
                    'INSERT INTO stock_movements (id, practice_id, batch_id, movement_type, from_location_id, quantity, actor_name, note, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([Router::id('mov'), $s['practiceId'], $batchId, 'write_off', $src['location_id'], $qty, $s['fullName'], (string)($b['note'] ?? 'Odpis / spotřeba'), Router::nowIso()]);
                $pdo->commit();
                Router::json(200, ['ok' => true]);
            } catch (\Throwable) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                Router::json(500, ['error' => 'Odpis ze skladu selhal.']);
            }
        });

        $router->add('GET', '/api/v1/m03/movements', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $stmt = $pdo->prepare('SELECT * FROM stock_movements WHERE practice_id = ? ORDER BY created_at DESC LIMIT 200');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, [
                'movements' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'batchId' => (string)$r['batch_id'],
                    'movementType' => (string)$r['movement_type'],
                    'fromLocationId' => $r['from_location_id'],
                    'toLocationId' => $r['to_location_id'],
                    'quantity' => (float)$r['quantity'],
                    'actorName' => $r['actor_name'],
                    'note' => $r['note'],
                    'createdAt' => (string)$r['created_at'],
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('GET', '/api/v1/m03/ledger', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $stmt = $pdo->prepare(
                'SELECT ml.*, p.name AS patient_name FROM medication_ledger ml
                 LEFT JOIN patients p ON p.id = ml.patient_id
                 WHERE ml.practice_id = ? ORDER BY ml.recorded_at DESC'
            );
            $stmt->execute([$s['practiceId']]);
            Router::json(200, [
                'ledger' => array_map(static fn(array $r): array => [
                    'id' => (string)$r['id'],
                    'practiceId' => (string)$r['practice_id'],
                    'patientId' => (string)$r['patient_id'],
                    'patientName' => $r['patient_name'],
                    'visitId' => $r['visit_id'],
                    'batchId' => (string)$r['batch_id'],
                    'medicationName' => (string)$r['medication_name'],
                    'batchNumber' => (string)$r['batch_number'],
                    'quantity' => (float)$r['quantity'],
                    'unit' => (string)$r['unit'],
                    'isOffLabel' => ((int)$r['is_off_label']) === 1,
                    'offLabelJustification' => $r['off_label_justification'],
                    'recordedAt' => (string)$r['recorded_at'],
                ], $stmt->fetchAll()),
            ]);
        });

        $router->add('GET', '/api/v1/m03/controlled-book', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $bStmt = $pdo->prepare('SELECT * FROM medication_batches WHERE practice_id = ? AND is_controlled_substance = 1 AND is_active = 1');
            $bStmt->execute([$s['practiceId']]);
            $batches = array_map([self::class, 'mapBatch'], $bStmt->fetchAll());

            $mStmt = $pdo->prepare(
                'SELECT sm.*, mb.medication_name, mb.batch_number, mb.unit
                 FROM stock_movements sm
                 JOIN medication_batches mb ON mb.id = sm.batch_id
                 WHERE sm.practice_id = ? AND mb.is_controlled_substance = 1
                 ORDER BY sm.created_at DESC'
            );
            $mStmt->execute([$s['practiceId']]);
            $entries = array_map(static fn(array $r): array => [
                'id' => (string)$r['id'],
                'date' => (string)$r['created_at'],
                'medicationName' => (string)$r['medication_name'],
                'batchNumber' => (string)$r['batch_number'],
                'movementType' => (string)$r['movement_type'],
                'quantity' => (float)$r['quantity'],
                'unit' => (string)$r['unit'],
                'actorName' => $r['actor_name'],
                'note' => $r['note'],
            ], $mStmt->fetchAll());

            Router::json(200, ['batches' => $batches, 'entries' => $entries]);
        });

        $router->add('GET', '/api/v1/m03/van-prep', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');
            $dateParam = substr((string)($ctx['query']['date'] ?? gmdate('Y-m-d')), 0, 10);
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateParam) !== 1) {
                Router::json(400, ['error' => 'Neplatný formát data (očekává se YYYY-MM-DD).']);
            }
            $soonIso = gmdate('Y-m-d', strtotime($dateParam . ' +30 days'));

            $calStmt = $pdo->prepare(
                "SELECT e.id, e.title, e.start_at, e.address, p.name AS patient_name, p.species_name
                 FROM calendar_events e
                 LEFT JOIN patients p ON p.id = e.patient_id AND p.practice_id = e.practice_id
                 WHERE e.practice_id = ? AND e.layer = 'vet_work' AND e.status != 'cancelled'
                   AND LEFT(e.start_at, 10) = ?
                 ORDER BY e.start_at ASC"
            );
            $calStmt->execute([$s['practiceId'], $dateParam]);
            $scheduledVisits = array_map(static fn(array $v): array => [
                'id' => (string)$v['id'],
                'title' => (string)$v['title'],
                'startAt' => (string)$v['start_at'],
                'address' => $v['address'] ?: null,
                'patientName' => $v['patient_name'] ?: null,
                'speciesName' => $v['species_name'] ?: null,
            ], $calStmt->fetchAll());

            $batStmt = $pdo->prepare(
                'SELECT b.*, loc.name AS location_name, loc.type AS location_type
                 FROM medication_batches b
                 LEFT JOIN locations loc ON loc.id = b.location_id AND loc.practice_id = b.practice_id
                 WHERE b.practice_id = ? AND b.is_active = 1
                 ORDER BY b.expiration_date ASC'
            );
            $batStmt->execute([$s['practiceId']]);
            $allBatches = $batStmt->fetchAll();

            $isVan = static fn(array $b): bool => in_array(strtolower((string)($b['location_type'] ?? '')), ['mobile_van', 'van'], true)
                || preg_match('/auto|vůz|vuz/iu', (string)($b['location_name'] ?? '')) === 1;

            $vanBatches = array_values(array_filter($allBatches, $isVan));
            $warehouseBatches = array_values(array_filter($allBatches, static fn(array $b): bool => !$isVan($b)));

            $lowStockVanBatches = [];
            foreach ($vanBatches as $b) {
                if ((float)$b['stock_qty'] <= (float)$b['min_stock_qty']) {
                    $lowStockVanBatches[] = [
                        'id' => (string)$b['id'],
                        'medicationName' => (string)$b['medication_name'],
                        'batchNumber' => (string)$b['batch_number'],
                        'stockQty' => (float)$b['stock_qty'],
                        'minStockQty' => (float)$b['min_stock_qty'],
                        'unit' => (string)$b['unit'],
                        'locationName' => (string)($b['location_name'] ?: $b['location_id']),
                    ];
                }
            }

            $expiringSoonBatches = [];
            foreach ($allBatches as $b) {
                if (substr((string)$b['expiration_date'], 0, 10) <= $soonIso && (float)$b['stock_qty'] > 0) {
                    $expiringSoonBatches[] = [
                        'id' => (string)$b['id'],
                        'medicationName' => (string)$b['medication_name'],
                        'batchNumber' => (string)$b['batch_number'],
                        'expirationDate' => (string)$b['expiration_date'],
                        'stockQty' => (float)$b['stock_qty'],
                        'unit' => (string)$b['unit'],
                        'locationName' => (string)($b['location_name'] ?: $b['location_id']),
                    ];
                }
            }

            $suggestedTransfers = [];
            foreach ($lowStockVanBatches as $low) {
                $sourceName = null;
                foreach ($warehouseBatches as $w) {
                    if (strcasecmp((string)$w['medication_name'], $low['medicationName']) === 0 && (float)$w['stock_qty'] > 1) {
                        $sourceName = (string)($w['location_name'] ?: 'Centrální sklad');
                        break;
                    }
                }
                $suggestedTransfers[] = [
                    'medicationName' => $low['medicationName'],
                    'neededQty' => (int)max(1, ceil($low['minStockQty'] - $low['stockQty'] + 2)),
                    'unit' => $low['unit'],
                    'targetVan' => $low['locationName'],
                    'sourceWarehouse' => $sourceName,
                ];
            }

            Router::json(200, [
                'date' => $dateParam,
                'scheduledVisits' => $scheduledVisits,
                'lowStockVanBatches' => $lowStockVanBatches,
                'expiringSoonBatches' => $expiringSoonBatches,
                'suggestedTransfers' => $suggestedTransfers,
            ]);
        });

        // Photo / PDF invoice & delivery-note AI extraction + 3-tier DB matching
        $router->add('POST', '/api/v1/m03/scan-document-photo', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');

            $b = $ctx['body'];
            $imageBase64 = trim((string)($b['imageBase64'] ?? ''));
            $mimeType = trim((string)($b['mimeType'] ?? 'image/jpeg'));
            $rawText = trim((string)($b['rawText'] ?? ''));

            // Strip data URI prefix if present
            if (preg_match('/^data:([^;]+);base64,(.+)$/s', $imageBase64, $dm) === 1) {
                $mimeType = trim($dm[1]);
                $imageBase64 = trim($dm[2]);
            }

            if ($imageBase64 === '' && $rawText === '') {
                Router::json(400, ['error' => 'Nahrajte fotografii / PDF dokladu nebo vložte text.']);
            }
            if ($imageBase64 !== '' && strlen($imageBase64) > 14_000_000) {
                Router::json(400, ['error' => 'Soubor je příliš velký (maximum je 10 MB).']);
            }
            $allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
            if (!in_array(strtolower($mimeType), $allowedMimes, true)) {
                $mimeType = 'image/jpeg';
            }

            $geminiKey = Router::resolvePracticeGeminiKey($pdo, $s['practiceId']);
            $source = 'demo-without-key';
            $warning = null;
            $supplierName = '';
            $documentRef = '';
            $documentDate = gmdate('Y-m-d');
            $extracted = [];

            if ($geminiKey !== '' && function_exists('curl_init') && $imageBase64 !== '') {
                $res = self::callGeminiDocumentPhoto($imageBase64, $mimeType, $geminiKey);
                if ($res !== null) {
                    $source = 'gemini-vision';
                    $supplierName = (string)($res['supplierName'] ?? '');
                    $documentRef = (string)($res['documentRef'] ?? '');
                    $documentDate = (string)($res['documentDate'] ?? gmdate('Y-m-d'));
                    $extracted = is_array($res['items'] ?? null) ? $res['items'] : [];
                } else {
                    $warning = 'AI vytěžení fotky se nepodařilo dokončit – zkontrolujte prosím čitelnost dokladu nebo upravte položky ručně.';
                }
            }

            if (count($extracted) === 0 && $rawText !== '') {
                $source = 'text-parser';
                foreach (preg_split('/\r?\n/', $rawText) ?: [] as $line) {
                    $line = trim($line);
                    if (strlen($line) < 3) continue;
                    $qty = 1.0;
                    $price = 0.0;
                    if (preg_match('/(\d+(?:[.,]\d+)?)\s*(?:ks|ml|tbl|bal|g|l)\b/iu', $line, $qm) === 1) {
                        $qty = (float)str_replace(',', '.', $qm[1]);
                    }
                    if (preg_match('/(\d+(?:[.,]\d+)?)\s*(?:kč|czk)/iu', $line, $pm) === 1) {
                        $price = (float)str_replace(',', '.', $pm[1]);
                    }
                    $cleanName = trim((string)preg_replace('/\b\d+(?:[.,]\d+)?\s*(?:ks|ml|tbl|bal|g|l|kč|czk)\b/iu', '', $line));
                    $extracted[] = [
                        'name' => $cleanName !== '' ? $cleanName : $line,
                        'quantity' => max(1.0, $qty),
                        'unit' => 'ks',
                        'batchNumber' => 'LOT-' . gmdate('ymd'),
                        'expirationDate' => gmdate('Y-m-d', strtotime('+18 months')),
                        'purchasePriceNet' => $price,
                        'vatRate' => 12,
                        'itemCategory' => 'MEDICATION',
                    ];
                }
            }

            if (count($extracted) === 0) {
                $source = 'demo-without-key';
                if ($warning === null) {
                    $warning = 'Na serveru zatím není nastaven Gemini API klíč – zobrazuji vzorové vytěžení dokladu pro vyzkoušení párování, cen a naskladnění.';
                }
                $supplierName = $supplierName !== '' ? $supplierName : 'Cymedica spol. s r.o.';
                $documentRef = $documentRef !== '' ? $documentRef : ('DL-' . gmdate('Ymd') . '-01');
                $extracted = [
                    [
                        'name' => 'Metacam 5 mg/ml injekční roztok',
                        'quantity' => 2,
                        'unit' => 'bal',
                        'batchNumber' => 'MC' . gmdate('ym') . '14',
                        'expirationDate' => gmdate('Y-m-d', strtotime('+24 months')),
                        'purchasePriceNet' => 485.0,
                        'vatRate' => 12,
                        'itemCategory' => 'MEDICATION',
                    ],
                    [
                        'name' => 'Sterilní injekční stříkačka 5 ml (bal. 100 ks)',
                        'quantity' => 1,
                        'unit' => 'bal',
                        'batchNumber' => 'MAT-' . gmdate('ym'),
                        'expirationDate' => gmdate('Y-m-d', strtotime('+36 months')),
                        'purchasePriceNet' => 165.0,
                        'vatRate' => 21,
                        'itemCategory' => 'MATERIAL',
                    ],
                ];
            }

            // Load practice catalog items for Tier-1 matching
            $catStmt = $pdo->prepare('SELECT * FROM catalog_items WHERE practice_id = ? AND is_active = 1');
            $catStmt->execute([$s['practiceId']]);
            $catalogItems = $catStmt->fetchAll();

            $uskvblStmt = $pdo->prepare(
                'SELECT preparation_id, name, registration_number, substances_json
                 FROM uskvbl_preparations
                 WHERE LOWER(name) LIKE ?
                 ORDER BY CHAR_LENGTH(name) ASC
                 LIMIT 1'
            );

            $stockStatsStmt = $pdo->prepare(
                'SELECT COALESCE(SUM(stock_qty), 0) AS total_qty,
                        COALESCE(SUM(stock_qty * COALESCE(purchase_price_net, 0)), 0) AS total_val,
                        COALESCE(MAX(purchase_price_net), 0) AS max_purchase
                 FROM medication_batches
                 WHERE practice_id = ? AND catalog_item_id = ? AND is_active = 1 AND stock_qty > 0'
            );

            $matchedItems = [];
            foreach ($extracted as $idx => $item) {
                $rawName = trim((string)($item['name'] ?? ''));
                if ($rawName === '') continue;
                $normName = mb_strtolower($rawName, 'UTF-8');
                $firstWord = preg_split('/\s+/u', $normName)[0] ?? $normName;

                $qty = max(0.01, (float)($item['quantity'] ?? 1));
                $unit = trim((string)($item['unit'] ?? 'ks')) ?: 'ks';
                $purchaseNet = max(0.0, round((float)($item['purchasePriceNet'] ?? 0), 2));
                $batchNo = trim((string)($item['batchNumber'] ?? '')) ?: ('LOT-' . gmdate('ymd') . '-' . ($idx + 1));
                $expDate = trim((string)($item['expirationDate'] ?? ''));
                if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $expDate) !== 1) {
                    $expDate = gmdate('Y-m-d', strtotime('+18 months'));
                }
                $catGuess = strtoupper(trim((string)($item['itemCategory'] ?? 'MEDICATION')));
                if (!in_array($catGuess, ['MEDICATION', 'MATERIAL', 'OTHER'], true)) {
                    $catGuess = 'MEDICATION';
                }

                // Tier 1: Match existing practice catalog
                $foundCatalog = null;
                foreach ($catalogItems as $ci) {
                    $ciName = mb_strtolower(trim((string)$ci['name']), 'UTF-8');
                    if ($ciName === $normName || (mb_strlen($firstWord, 'UTF-8') >= 4 && str_contains($ciName, $firstWord))) {
                        $foundCatalog = $ci;
                        break;
                    }
                }

                if ($foundCatalog !== null) {
                    $marginPct = $foundCatalog['margin_pct'] !== null ? (float)$foundCatalog['margin_pct'] : 50.0;
                    $vatRate = (int)($foundCatalog['vat_rate'] ?? ($catGuess === 'MEDICATION' ? 12 : 21));
                    $suggestedSell = $purchaseNet > 0
                        ? round($purchaseNet * (1.0 + $marginPct / 100.0), 2)
                        : (float)$foundCatalog['unit_price_net'];

                    $existingQty = 0.0;
                    $existingWeightedPurchase = null;
                    $existingMaxPurchase = null;
                    try {
                        $stockStatsStmt->execute([$s['practiceId'], (string)$foundCatalog['id']]);
                        $st = $stockStatsStmt->fetch();
                        if ($st && (float)$st['total_qty'] > 0) {
                            $existingQty = round((float)$st['total_qty'], 2);
                            $existingWeightedPurchase = round(((float)$st['total_val']) / ((float)$st['total_qty']), 2);
                            $existingMaxPurchase = round((float)$st['max_purchase'], 2);
                        }
                    } catch (\Throwable) {
                        // ignore stats failure
                    }

                    $matchedItems[] = [
                        'tempId' => 'scan_' . ($idx + 1),
                        'matchType' => 'catalog',
                        'name' => $rawName,
                        'matchedCatalogItemId' => (string)$foundCatalog['id'],
                        'matchedCatalogName' => (string)$foundCatalog['name'],
                        'previousPurchasePriceNet' => $foundCatalog['purchase_price_net'] !== null ? (float)$foundCatalog['purchase_price_net'] : null,
                        'previousUnitPriceNet' => (float)$foundCatalog['unit_price_net'],
                        'existingStockQty' => $existingQty,
                        'existingWeightedPurchaseNet' => $existingWeightedPurchase,
                        'existingMaxPurchaseNet' => $existingMaxPurchase,
                        'uskvblPreparationId' => null,
                        'uskvblRegNo' => null,
                        'activeSubstance' => null,
                        'itemCategory' => (string)($foundCatalog['item_type'] ?? $catGuess),
                        'quantity' => $qty,
                        'unit' => (string)($foundCatalog['unit'] ?: $unit),
                        'batchNumber' => $batchNo,
                        'expirationDate' => $expDate,
                        'purchasePriceNet' => $purchaseNet,
                        'marginPct' => $marginPct,
                        'unitPriceNet' => $suggestedSell,
                        'vatRate' => $vatRate,
                    ];
                    continue;
                }

                // Tier 2: Match ÚSKVBL registry (2,269 preparations)
                $foundUskvbl = null;
                if (mb_strlen($firstWord, 'UTF-8') >= 3) {
                    try {
                        $uskvblStmt->execute([$firstWord . '%']);
                        $uRow = $uskvblStmt->fetch();
                        if ($uRow) {
                            $foundUskvbl = $uRow;
                        }
                    } catch (\Throwable) {
                        // ignore if table unavailable
                    }
                }

                if ($foundUskvbl !== null) {
                    $subs = Router::parseJson((string)($foundUskvbl['substances_json'] ?? '[]'), []);
                    $marginPct = 50.0;
                    $suggestedSell = $purchaseNet > 0 ? round($purchaseNet * 1.5, 2) : 0.0;
                    $matchedItems[] = [
                        'tempId' => 'scan_' . ($idx + 1),
                        'matchType' => 'uskvbl',
                        'name' => (string)$foundUskvbl['name'],
                        'matchedCatalogItemId' => null,
                        'matchedCatalogName' => null,
                        'previousPurchasePriceNet' => null,
                        'previousUnitPriceNet' => null,
                        'uskvblPreparationId' => (string)$foundUskvbl['preparation_id'],
                        'uskvblRegNo' => (string)($foundUskvbl['registration_number'] ?? ''),
                        'activeSubstance' => is_array($subs) && count($subs) > 0 ? implode(', ', array_slice($subs, 0, 3)) : null,
                        'itemCategory' => 'MEDICATION',
                        'quantity' => $qty,
                        'unit' => $unit,
                        'batchNumber' => $batchNo,
                        'expirationDate' => $expDate,
                        'purchasePriceNet' => $purchaseNet,
                        'marginPct' => $marginPct,
                        'unitPriceNet' => $suggestedSell,
                        'vatRate' => 12,
                    ];
                    continue;
                }

                // Tier 3: New custom / material item
                $vatRate = isset($item['vatRate']) ? (int)$item['vatRate'] : ($catGuess === 'MEDICATION' ? 12 : 21);
                $marginPct = $catGuess === 'MEDICATION' ? 50.0 : 35.0;
                $suggestedSell = $purchaseNet > 0 ? round($purchaseNet * (1.0 + $marginPct / 100.0), 2) : 0.0;
                $matchedItems[] = [
                    'tempId' => 'scan_' . ($idx + 1),
                    'matchType' => 'new',
                    'name' => $rawName,
                    'matchedCatalogItemId' => null,
                    'matchedCatalogName' => null,
                    'previousPurchasePriceNet' => null,
                    'previousUnitPriceNet' => null,
                    'uskvblPreparationId' => null,
                    'uskvblRegNo' => null,
                    'activeSubstance' => null,
                    'itemCategory' => $catGuess,
                    'quantity' => $qty,
                    'unit' => $unit,
                    'batchNumber' => $batchNo,
                    'expirationDate' => $expDate,
                    'purchasePriceNet' => $purchaseNet,
                    'marginPct' => $marginPct,
                    'unitPriceNet' => $suggestedSell,
                    'vatRate' => $vatRate,
                ];
            }

            Router::json(200, [
                'source' => $source,
                'warning' => $warning,
                'supplierName' => $supplierName,
                'documentRef' => $documentRef,
                'documentDate' => $documentDate,
                'items' => $matchedItems,
            ]);
        });

        // Commit scanned document items into Catalog + Stock Batches (+ optional instant sale document)
        $router->add('POST', '/api/v1/m03/commit-scanned-intake', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M03');

            $b = $ctx['body'];
            $locId = trim((string)($b['locationId'] ?? ''));
            $supplierName = trim((string)($b['supplierName'] ?? '')) ?: null;
            $documentRef = trim((string)($b['documentRef'] ?? '')) ?: null;
            $rawPolicy = trim((string)($b['priceUpdatePolicy'] ?? ''));
            $allowedPolicies = ['protect_margin', 'weighted_avg', 'always_overwrite', 'never'];
            if (in_array($rawPolicy, $allowedPolicies, true)) {
                $pricePolicy = $rawPolicy;
            } else {
                $pricePolicy = (!isset($b['updateCatalogPrices']) || !empty($b['updateCatalogPrices']))
                    ? 'protect_margin'
                    : 'never';
            }
            $createCatalog = !isset($b['createMissingCatalogItems']) || !empty($b['createMissingCatalogItems']);
            $instantSaleClientId = trim((string)($b['instantSaleClientId'] ?? ''));
            $instantSalePayment = trim((string)($b['instantSalePaymentMethod'] ?? 'cash')) ?: 'cash';
            $items = is_array($b['items'] ?? null) ? $b['items'] : [];

            if (count($items) === 0) {
                Router::json(400, ['error' => 'Vyberte alespoň jednu položku k naskladnění.']);
            }

            // Fallback location if none selected
            if ($locId === '') {
                $lStmt = $pdo->prepare('SELECT id FROM locations WHERE practice_id = ? AND is_active = 1 ORDER BY created_at ASC LIMIT 1');
                $lStmt->execute([$s['practiceId']]);
                $locRow = $lStmt->fetch();
                $locId = $locRow ? (string)$locRow['id'] : 'loc_default';
            }

            if ($instantSaleClientId !== '') {
                $cCheck = $pdo->prepare('SELECT id FROM clients WHERE id = ? AND practice_id = ? AND is_active = 1');
                $cCheck->execute([$instantSaleClientId, $s['practiceId']]);
                if (!$cCheck->fetch()) {
                    Router::json(404, ['error' => 'Zvolený klient pro okamžitý prodej nebyl nalezen.']);
                }
            }

            $now = Router::nowIso();
            $createdBatches = 0;
            $updatedCatalog = 0;
            $protectedCatalog = 0;
            $createdCatalog = 0;
            $docItems = [];
            $billingDocumentId = null;

            $curCatStmt = $pdo->prepare('SELECT unit_price_net, purchase_price_net FROM catalog_items WHERE id = ? AND practice_id = ?');
            $stockStatsStmt = $pdo->prepare(
                'SELECT COALESCE(SUM(stock_qty), 0) AS total_qty,
                        COALESCE(SUM(stock_qty * COALESCE(purchase_price_net, 0)), 0) AS total_val
                 FROM medication_batches
                 WHERE practice_id = ? AND catalog_item_id = ? AND is_active = 1 AND stock_qty > 0'
            );

            $pdo->beginTransaction();
            try {
                foreach ($items as $idx => $it) {
                    $name = trim((string)($it['name'] ?? ''));
                    if ($name === '') continue;
                    $qty = max(0.01, (float)($it['quantity'] ?? 1));
                    $unit = trim((string)($it['unit'] ?? 'ks')) ?: 'ks';
                    $purchaseNet = max(0.0, round((float)($it['purchasePriceNet'] ?? 0), 2));
                    $marginPct = isset($it['marginPct']) ? (float)$it['marginPct'] : 50.0;
                    $sellNet = max(0.0, round((float)($it['unitPriceNet'] ?? 0), 2));
                    $vatRate = (int)($it['vatRate'] ?? 12);
                    $catType = strtoupper(trim((string)($it['itemCategory'] ?? 'MEDICATION')));
                    if (!in_array($catType, ['MEDICATION', 'MATERIAL', 'OTHER', 'PROCEDURE'], true)) {
                        $catType = 'MEDICATION';
                    }
                    $batchNo = trim((string)($it['batchNumber'] ?? '')) ?: ('LOT-' . gmdate('ymd') . '-' . ($idx + 1));
                    $expDate = trim((string)($it['expirationDate'] ?? ''));
                    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $expDate) !== 1) {
                        $expDate = gmdate('Y-m-d', strtotime('+18 months'));
                    }
                    $uskvblId = trim((string)($it['uskvblPreparationId'] ?? '')) ?: null;
                    $uskvblReg = trim((string)($it['uskvblRegNo'] ?? '')) ?: null;
                    $activeSub = trim((string)($it['activeSubstance'] ?? '')) ?: null;
                    $catalogItemId = trim((string)($it['matchedCatalogItemId'] ?? '')) ?: null;

                    // 1. Update or Create catalog item with stock-aware price policy
                    if ($catalogItemId !== null && $pricePolicy !== 'never') {
                        $curCatStmt->execute([$catalogItemId, $s['practiceId']]);
                        $curCat = $curCatStmt->fetch() ?: null;
                        $curSell = $curCat ? (float)$curCat['unit_price_net'] : 0.0;
                        $curPurch = ($curCat && $curCat['purchase_price_net'] !== null) ? (float)$curCat['purchase_price_net'] : 0.0;

                        $stockStatsStmt->execute([$s['practiceId'], $catalogItemId]);
                        $st = $stockStatsStmt->fetch();
                        $existQty = $st ? (float)$st['total_qty'] : 0.0;
                        $existVal = $st ? (float)$st['total_val'] : 0.0;

                        $finalCatalogPurch = $purchaseNet;
                        $finalCatalogSell = $sellNet;
                        $shouldUpdate = true;

                        if ($pricePolicy === 'protect_margin' && $existQty > 0 && $sellNet < $curSell) {
                            // Keep higher selling price until older higher-cost batches are sold out
                            $shouldUpdate = false;
                            $protectedCatalog++;
                        } elseif ($pricePolicy === 'weighted_avg' && $existQty > 0) {
                            $avgPurch = round(($existVal + ($qty * $purchaseNet)) / ($existQty + $qty), 2);
                            $finalCatalogPurch = $avgPurch;
                            $finalCatalogSell = round($avgPurch * (1.0 + $marginPct / 100.0), 2);
                        } elseif ($pricePolicy === 'protect_margin' && $purchaseNet < $curPurch && $existQty > 0) {
                            $finalCatalogPurch = $curPurch;
                        }

                        if ($shouldUpdate) {
                            $pdo->prepare(
                                'UPDATE catalog_items
                                 SET purchase_price_net = ?, unit_price_net = ?, vat_rate = ?,
                                     pricing_mode = ?, margin_pct = ?, supplier_name = COALESCE(?, supplier_name),
                                     updated_at = ?
                                 WHERE id = ? AND practice_id = ?'
                            )->execute([
                                $finalCatalogPurch,
                                $finalCatalogSell,
                                $vatRate,
                                'markup',
                                $marginPct,
                                $supplierName,
                                $now,
                                $catalogItemId,
                                $s['practiceId'],
                            ]);
                            $updatedCatalog++;
                        }
                    } elseif ($catalogItemId === null && $createCatalog) {
                        $catalogItemId = Router::id('cat');
                        $code = $uskvblReg ?: (strtoupper(substr($catType, 0, 3)) . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 5)));
                        $pdo->prepare(
                            'INSERT INTO catalog_items (
                               id, practice_id, code, name, item_type, unit, unit_price_net, vat_rate,
                               purchase_price_net, pricing_mode, margin_pct, supplier_name, notes,
                               is_active, updated_at
                             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
                        )->execute([
                            $catalogItemId,
                            $s['practiceId'],
                            $code,
                            $name,
                            $catType,
                            $unit,
                            $sellNet,
                            $vatRate,
                            $purchaseNet,
                            'markup',
                            $marginPct,
                            $supplierName,
                            $documentRef ? ('Založeno z dokladu ' . $documentRef) : 'Založeno z vyfoceného dokladu',
                            $now,
                        ]);
                        $createdCatalog++;
                    }

                    // 2. Receive batch into stock (and immediately dispense if instantSaleClientId is set)
                    $batchId = Router::id('bat');
                    $finalStockQty = $instantSaleClientId !== '' ? 0.0 : $qty;
                    $pdo->prepare(
                        'INSERT INTO medication_batches (
                           id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id,
                           medication_name, active_substance, batch_number, expiration_date,
                           stock_qty, min_stock_qty, unit, purchase_price_net,
                           document_ref, notes, is_active, food_producing_allowed,
                           default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs,
                           target_species_json, supplier_name, is_controlled_substance, received_at
                         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1, 0, 0, 0, 0, ?, ?, 0, ?)'
                    )->execute([
                        $batchId,
                        $s['practiceId'],
                        $locId,
                        $catType === 'PROCEDURE' ? 'OTHER' : $catType,
                        $catalogItemId,
                        $uskvblId,
                        $name,
                        $activeSub,
                        $batchNo,
                        $expDate,
                        $finalStockQty,
                        $unit,
                        $purchaseNet,
                        $documentRef,
                        $instantSaleClientId !== '' ? 'Příjem z fotky dokladu + okamžitý prodej' : 'Příjem z fotky dokladu',
                        '[]',
                        $supplierName,
                        $now,
                    ]);
                    $createdBatches++;

                    $pdo->prepare(
                        'INSERT INTO stock_movements (id, practice_id, batch_id, movement_type, to_location_id, quantity, actor_name, note, created_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
                    )->execute([
                        Router::id('mov'),
                        $s['practiceId'],
                        $batchId,
                        'receipt',
                        $locId,
                        $qty,
                        $s['fullName'],
                        $documentRef ? ('Příjem z dokladu ' . $documentRef) : 'Příjem z fotky dokladu',
                        $now,
                    ]);

                    if ($instantSaleClientId !== '') {
                        $pdo->prepare(
                            'INSERT INTO stock_movements (id, practice_id, batch_id, movement_type, from_location_id, quantity, actor_name, note, created_at)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
                        )->execute([
                            Router::id('mov'),
                            $s['practiceId'],
                            $batchId,
                            'dispense',
                            $locId,
                            $qty,
                            $s['fullName'],
                            'Okamžitý výdej / prodej z přijatého dokladu',
                            $now,
                        ]);
                        $docItems[] = [
                            'label' => $name,
                            'quantity' => $qty,
                            'unit' => $unit,
                            'unitPriceNet' => $sellNet,
                            'vatRate' => $vatRate,
                        ];
                    }
                }

                // 3. Optional instant sale billing document
                if ($instantSaleClientId !== '' && count($docItems) > 0) {
                    $pStmt = $pdo->prepare('SELECT is_vat_payer, iban FROM practices WHERE id = ?');
                    $pStmt->execute([$s['practiceId']]);
                    $practice = $pStmt->fetch() ?: ['is_vat_payer' => 1, 'iban' => 'CZ6508000000192000145399'];
                    $isVat = ((int)$practice['is_vat_payer']) === 1;

                    $totalNet = 0.0;
                    $totalVat = 0.0;
                    foreach ($docItems as $di) {
                        $net = round((float)$di['quantity'] * (float)$di['unitPriceNet'], 2);
                        $vr = $isVat ? (float)$di['vatRate'] : 0.0;
                        $totalNet += $net;
                        $totalVat += round($net * ($vr / 100.0), 2);
                    }
                    $totalNet = round($totalNet, 2);
                    $totalVat = round($totalVat, 2);
                    $totalGross = round($totalNet + $totalVat, 2);

                    $billingDocumentId = Router::id('doc');
                    $seq = random_int(10000, 99999);
                    $docNumber = sprintf('UCT-%d-%05d', (int)gmdate('Y'), $seq);
                    $vs = sprintf('%d%05d', (int)gmdate('Y'), $seq);
                    $isContact = in_array($instantSalePayment, ['cash', 'card', 'terminal'], true) ? 1 : 0;
                    $eetStatus = $isContact ? 'ok_sandbox' : 'skipped_non_contact';
                    $eetId = $isContact ? ('FIK-' . strtoupper(bin2hex(random_bytes(8)))) : null;
                    $iban = preg_replace('/\s+/', '', (string)($practice['iban'] ?: 'CZ6508000000192000145399'));
                    $spayd = sprintf('SPD*1.0*ACC:%s*AM:%.2f*CC:CZK*X-VS:%s*MSG:%s', $iban, $totalGross, $vs, $docNumber);
                    $paidAt = $instantSalePayment === 'bank_transfer' ? null : $now;

                    $pdo->prepare(
                        'INSERT INTO documents (
                           id, practice_id, doc_type, doc_number, variable_symbol, client_id, patient_id, visit_id,
                           items_json, total_net, total_vat, total_gross, payment_method, is_contact_payment,
                           eet_status, eet_receipt_id, spayd_qr, due_date, paid_at, bank_match_status, issued_at
                         ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                    )->execute([
                        $billingDocumentId,
                        $s['practiceId'],
                        'receipt',
                        $docNumber,
                        $vs,
                        $instantSaleClientId,
                        json_encode($docItems, JSON_UNESCAPED_UNICODE),
                        $totalNet,
                        $totalVat,
                        $totalGross,
                        $instantSalePayment,
                        $isContact,
                        $eetStatus,
                        $eetId,
                        $spayd,
                        gmdate('Y-m-d', strtotime('+14 days')),
                        $paidAt,
                        $paidAt ? 'matched' : 'unmatched',
                        $now,
                    ]);
                }

                $pdo->commit();
                Router::json(201, [
                    'ok' => true,
                    'createdBatchesCount' => $createdBatches,
                    'updatedCatalogCount' => $updatedCatalog,
                    'protectedCatalogCount' => $protectedCatalog,
                    'createdCatalogCount' => $createdCatalog,
                    'billingDocumentId' => $billingDocumentId,
                ]);
            } catch (\Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                Router::json(500, ['error' => 'Naskladnění položek z dokladu selhalo: ' . $e->getMessage()]);
            }
        });
    }

    private static function callGeminiDocumentPhoto(string $base64, string $mimeType, string $apiKey): ?array
    {
        $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' . rawurlencode($apiKey);
        $prompt = 'Jsi veterinární účetní a skladový asistent. Z přiložené fotografie nebo PDF faktury / účtenky / dodacího listu vytěž přesně všechna léčiva, veterinární materiál a položky. '
            . 'Vrať POUZE čistý JSON objekt bez markdownu s klíči: '
            . '{"supplierName": string, "documentRef": string, "documentDate": "YYYY-MM-DD", '
            . '"items": [{"name": string, "quantity": number, "unit": "ks"|"ml"|"tbl"|"bal"|"g"|"l", '
            . '"batchNumber": string, "expirationDate": "YYYY-MM-DD", "purchasePriceNet": number, '
            . '"vatRate": 12|21|0, "itemCategory": "MEDICATION"|"MATERIAL"|"OTHER"}]}. '
            . 'U nákupní ceny uváděj jednotkovou cenu bez DPH v CZK (pokud je na dokladu jen cena s DPH, přepočítej ji bez DPH). Pokud šarže nebo expirace na dokladu chybí, vrať prázdný řetězec.';

        $payload = json_encode([
            'contents' => [
                [
                    'role' => 'user',
                    'parts' => [
                        ['text' => $prompt],
                        ['inline_data' => ['mime_type' => $mimeType, 'data' => $base64]],
                    ],
                ],
            ],
            'generationConfig' => [
                'temperature' => 0.1,
                'responseMimeType' => 'application/json',
            ],
        ], JSON_UNESCAPED_UNICODE);

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_TIMEOUT => 30,
        ]);
        $raw = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if (!is_string($raw) || $status < 200 || $status >= 300) {
            return null;
        }
        $decoded = json_decode($raw, true);
        $text = $decoded['candidates'][0]['content']['parts'][0]['text'] ?? null;
        if (!is_string($text) || trim($text) === '') {
            return null;
        }
        $text = trim(preg_replace('/^```(?:json)?\s*|\s*```$/m', '', $text) ?: $text);
        $parsed = json_decode($text, true);
        return is_array($parsed) ? $parsed : null;
    }

    private static function mapBatch(array $r): array
    {
        return [
            'id' => (string)$r['id'],
            'practiceId' => (string)$r['practice_id'],
            'locationId' => (string)$r['location_id'],
            'itemCategory' => (string)($r['item_category'] ?? 'MEDICATION'),
            'catalogItemId' => $r['catalog_item_id'],
            'uskvblPreparationId' => $r['uskvbl_preparation_id'],
            'medicationName' => (string)$r['medication_name'],
            'activeSubstance' => $r['active_substance'],
            'batchNumber' => (string)$r['batch_number'],
            'expirationDate' => (string)$r['expiration_date'],
            'openedAt' => $r['opened_at'],
            'openedShelfLifeDays' => $r['opened_shelf_life_days'] !== null ? (int)$r['opened_shelf_life_days'] : null,
            'stockQty' => (float)$r['stock_qty'],
            'minStockQty' => (float)$r['min_stock_qty'],
            'unit' => (string)$r['unit'],
            'purchasePriceNet' => $r['purchase_price_net'] !== null ? (float)$r['purchase_price_net'] : null,
            'foodProducingAllowed' => ((int)$r['food_producing_allowed']) === 1,
            'defaultWithdrawalDaysMeat' => (int)$r['default_withdrawal_days_meat'],
            'defaultWithdrawalDaysMilk' => (int)$r['default_withdrawal_days_milk'],
            'defaultWithdrawalDaysEggs' => (int)$r['default_withdrawal_days_eggs'],
            'targetSpecies' => Router::parseJson($r['target_species_json'] ?? '[]', []),
            'supplierName' => $r['supplier_name'],
            'isControlledSubstance' => ((int)($r['is_controlled_substance'] ?? 0)) === 1,
            'receivedAt' => (string)$r['received_at'],
        ];
    }
}
