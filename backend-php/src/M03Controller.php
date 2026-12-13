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
