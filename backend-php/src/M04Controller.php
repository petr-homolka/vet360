<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class M04Controller
{
    public static function register(Router $router): void
    {
        $router->add('GET', '/api/v1/m04/documents', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireAuth($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');

            $sql = 'SELECT * FROM documents WHERE practice_id = ?';
            $args = [$s['practiceId']];
            if ($s['role'] === 'client_portal') {
                $sql .= ' AND client_id = ?';
                $args[] = $s['clientId'] ?? '';
            } elseif (!empty($ctx['query']['clientId'])) {
                $sql .= ' AND client_id = ?';
                $args[] = (string)$ctx['query']['clientId'];
            }
            $sql .= ' ORDER BY issued_at DESC';

            $stmt = $pdo->prepare($sql);
            $stmt->execute($args);
            Router::json(200, ['documents' => array_map([self::class, 'mapDoc'], $stmt->fetchAll())]);
        });

        $router->add('POST', '/api/v1/m04/documents', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');
            $b = $ctx['body'];
            $clientId = trim((string)($b['clientId'] ?? ''));
            $items = $b['items'] ?? [];
            if ($clientId === '' || !is_array($items) || count($items) === 0) {
                Router::json(400, ['error' => 'Vyberte klienta a alespoň jednu položku dokladu.']);
            }

            // Multi-tenant client ownership verification
            $cCheck = $pdo->prepare('SELECT id FROM clients WHERE id = ? AND practice_id = ? AND is_active = 1');
            $cCheck->execute([$clientId, $s['practiceId']]);
            if (!$cCheck->fetch()) {
                Router::json(404, ['error' => 'Zvolený klient nebyl v této praxi nalezen.']);
            }

            $pStmt = $pdo->prepare('SELECT is_vat_payer, iban FROM practices WHERE id = ?');
            $pStmt->execute([$s['practiceId']]);
            $practice = $pStmt->fetch() ?: ['is_vat_payer' => 1, 'iban' => 'CZ6508000000192000145399'];
            $isVat = ((int)$practice['is_vat_payer']) === 1;

            $totalNet = 0.0;
            $totalVat = 0.0;
            foreach ($items as $it) {
                $qty = (float)($it['quantity'] ?? 1);
                $net = round($qty * (float)($it['unitPriceNet'] ?? 0), 2);
                $vatRate = $isVat ? (float)($it['vatRate'] ?? 21) : 0.0;
                $totalNet += $net;
                $totalVat += round($net * ($vatRate / 100.0), 2);
            }
            $totalNet = round($totalNet, 2);
            $totalVat = round($totalVat, 2);
            $totalGross = round($totalNet + $totalVat, 2);

            $id = Router::id('doc');
            $now = Router::nowIso();
            $docType = (string)($b['docType'] ?? 'receipt');
            $prefix = $docType === 'invoice' ? 'FAK' : 'UCT';
            $seq = random_int(10000, 99999);
            $docNumber = sprintf('%s-%d-%05d', $prefix, (int)gmdate('Y'), $seq);
            $vs = sprintf('%d%05d', (int)gmdate('Y'), $seq);
            $paymentMethod = (string)($b['paymentMethod'] ?? 'cash');
            $isContact = in_array($paymentMethod, ['cash', 'card', 'terminal'], true) ? 1 : 0;
            $eetStatus = $isContact ? 'ok_sandbox' : 'skipped_non_contact';
            $eetId = $isContact ? ('FIK-' . strtoupper(bin2hex(random_bytes(8)))) : null;
            $iban = preg_replace('/\s+/', '', (string)($practice['iban'] ?: 'CZ6508000000192000145399'));
            $spayd = sprintf('SPD*1.0*ACC:%s*AM:%.2f*CC:CZK*X-VS:%s*MSG:%s', $iban, $totalGross, $vs, $docNumber);
            $paidAt = $paymentMethod === 'bank_transfer' ? null : $now;

            $pdo->prepare(
                'INSERT INTO documents (
                   id, practice_id, doc_type, doc_number, variable_symbol, client_id, patient_id, visit_id,
                   items_json, total_net, total_vat, total_gross, payment_method, is_contact_payment,
                   eet_status, eet_receipt_id, spayd_qr, due_date, paid_at, bank_match_status, issued_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $id,
                $s['practiceId'],
                $docType,
                $docNumber,
                $vs,
                $clientId,
                $b['patientId'] ?? null,
                $b['visitId'] ?? null,
                json_encode(array_values($items), JSON_UNESCAPED_UNICODE),
                $totalNet,
                $totalVat,
                $totalGross,
                $paymentMethod,
                $isContact,
                $eetStatus,
                $eetId,
                $spayd,
                $b['dueDate'] ?? ($docType === 'invoice' ? gmdate('Y-m-d', time() + 14 * 86400) : null),
                $paidAt,
                $paidAt !== null ? 'matched' : 'unmatched',
                $now,
            ]);

            $stmt = $pdo->prepare('SELECT * FROM documents WHERE id = ?');
            $stmt->execute([$id]);
            Router::json(201, ['document' => self::mapDoc($stmt->fetch())]);
        });

        $router->add('POST', '/api/v1/m04/documents/:id/pay', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');
            $now = Router::nowIso();
            $stmt = $pdo->prepare('UPDATE documents SET paid_at = ?, bank_match_status = ? WHERE id = ? AND practice_id = ?');
            $stmt->execute([$now, 'matched', (string)$ctx['params']['id'], $s['practiceId']]);
            if ($stmt->rowCount() === 0) {
                Router::json(404, ['error' => 'Doklad nebyl nalezen.']);
            }
            Router::json(200, ['ok' => true, 'paidAt' => $now]);
        });

        $router->add('POST', '/api/v1/m04/documents/:id/send-email', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');

            $docId = (string)$ctx['params']['id'];
            $dStmt = $pdo->prepare('SELECT * FROM documents WHERE id = ? AND practice_id = ? LIMIT 1');
            $dStmt->execute([$docId, $s['practiceId']]);
            $doc = $dStmt->fetch();
            if (!$doc) {
                Router::json(404, ['error' => 'Doklad nebyl nalezen.']);
            }

            $cStmt = $pdo->prepare('SELECT display_name, email FROM clients WHERE id = ? AND practice_id = ? LIMIT 1');
            $cStmt->execute([$doc['client_id'], $s['practiceId']]);
            $client = $cStmt->fetch() ?: ['display_name' => 'Klient', 'email' => ''];

            $pStmt = $pdo->prepare('SELECT name, ico, dic, iban, phone, email FROM practices WHERE id = ? LIMIT 1');
            $pStmt->execute([$s['practiceId']]);
            $prac = $pStmt->fetch() ?: ['name' => 'Vetivo Ordinace'];

            $toEmail = trim((string)($ctx['body']['toEmail'] ?? $client['email'] ?? ''));
            if ($toEmail === '' || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
                Router::json(400, ['error' => 'Klient nemá vyplněný platný e-mail. Zadejte e-mailovou adresu příjemce.']);
            }

            $items = Router::parseJson($doc['items_json'] ?? '[]', []);
            $esc = static fn(string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
            $fmt = static fn(float $n): string => number_format($n, 2, ',', ' ') . ' Kč';
            $docLabel = ((string)$doc['doc_type']) === 'invoice' ? 'Faktura' : 'Pokladní účtenka';
            $docNum = (string)$doc['doc_number'];

            $rowsHtml = '';
            foreach ($items as $it) {
                $qty = (float)($it['quantity'] ?? 1);
                $unit = (string)($it['unit'] ?? 'ks');
                $unitNet = (float)($it['unitPriceNet'] ?? 0);
                $lineNet = $qty * $unitNet;
                $rowsHtml .= '<tr>'
                    . '<td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;">' . $esc((string)($it['name'] ?? '')) . '</td>'
                    . '<td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;white-space:nowrap;">' . $esc(rtrim(rtrim(number_format($qty, 2, ',', ' '), '0'), ',') . ' ' . $unit) . '</td>'
                    . '<td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;white-space:nowrap;">' . $esc($fmt($lineNet)) . '</td>'
                    . '</tr>';
            }

            $paidNote = !empty($doc['paid_at'])
                ? '<span style="color:#02835c;font-weight:600;">Uhrazeno</span>'
                : '<span style="color:#b45309;font-weight:600;">K úhradě' . (!empty($doc['due_date']) ? (' do ' . $esc((string)$doc['due_date'])) : '') . '</span>';

            $bodyHtml = '<p>Dobrý den, <strong>' . $esc((string)$client['display_name']) . '</strong>,</p>'
                . '<p>v příloze / níže zasíláme přehled dokladu <strong>' . $esc($docLabel . ' ' . $docNum) . '</strong>.</p>'
                . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0;border-collapse:collapse;font-size:14px;">'
                . '<thead><tr style="background:#f7f6fe;text-align:left;">'
                . '<th style="padding:8px 6px;">Položka</th>'
                . '<th style="padding:8px 6px;text-align:right;">Množství</th>'
                . '<th style="padding:8px 6px;text-align:right;">Bez DPH</th>'
                . '</tr></thead><tbody>' . $rowsHtml . '</tbody></table>'
                . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:12px;font-size:14px;">'
                . '<tr><td style="padding:3px 0;color:#696969;">Základ bez DPH:</td><td style="text-align:right;">' . $esc($fmt((float)$doc['total_net'])) . '</td></tr>'
                . '<tr><td style="padding:3px 0;color:#696969;">DPH celkem:</td><td style="text-align:right;">' . $esc($fmt((float)$doc['total_vat'])) . '</td></tr>'
                . '<tr><td style="padding:8px 0 4px;font-weight:700;font-size:16px;border-top:1px solid #e3e3e3;">Celkem k úhradě:</td><td style="padding:8px 0 4px;text-align:right;font-weight:700;font-size:16px;border-top:1px solid #e3e3e3;">' . $esc($fmt((float)$doc['total_gross'])) . '</td></tr>'
                . '</table>'
                . '<div style="margin-top:18px;padding:14px 16px;background:#f9fff6;border:1px solid #d4f4cc;border-radius:12px;font-size:13px;">'
                . '<div><strong>Stav:</strong> ' . $paidNote . '</div>'
                . '<div><strong>Variabilní symbol:</strong> ' . $esc((string)$doc['variable_symbol']) . '</div>'
                . (!empty($prac['iban']) ? ('<div><strong>IBAN:</strong> ' . $esc((string)$prac['iban']) . '</div>') : '')
                . '</div>';

            $cfg = SmtpMailer::resolveConfig($pdo, $s['practiceId']);
            $html = SmtpMailer::wrapHtmlTemplate("{$docLabel} {$docNum}", $bodyHtml, (string)($prac['name'] ?? $cfg['fromName']));
            $res = SmtpMailer::send($cfg, $toEmail, "{$docLabel} {$docNum} – " . (string)($prac['name'] ?? 'Vetivo'), $html);

            if (!$res['ok']) {
                Router::json(502, ['ok' => false, 'error' => $res['error'] ?? 'Odeslání dokladu e-mailem se nezdařilo.']);
            }

            Router::writeAuditLog($pdo, $s['practiceId'], $s, 'document', $docId, 'SEND_EMAIL', "Odeslán doklad {$docNum} na {$toEmail}");
            Router::json(200, [
                'ok' => true,
                'sentTo' => $toEmail,
                'transport' => $res['transport'],
                'message' => "Doklad {$docNum} byl odeslán na adresu {$toEmail}.",
            ]);
        });

        $router->add('POST', '/api/v1/m04/eet-flush', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');
            $stmt = $pdo->prepare(
                "SELECT id FROM documents WHERE practice_id = ? AND is_contact_payment = 1 AND eet_status IN ('queued_offline','error')"
            );
            $stmt->execute([$s['practiceId']]);
            $rows = $stmt->fetchAll();
            $upd = $pdo->prepare("UPDATE documents SET eet_status = 'ok_sandbox', eet_receipt_id = ? WHERE id = ? AND practice_id = ?");
            $flushed = 0;
            foreach ($rows as $r) {
                $upd->execute(['FIK-' . strtoupper(bin2hex(random_bytes(8))), $r['id'], $s['practiceId']]);
                $flushed++;
            }
            Router::json(200, ['ok' => true, 'flushedCount' => $flushed]);
        });

        $router->add('POST', '/api/v1/m04/bank-match', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');
            $txs = $ctx['body']['transactions'] ?? [];
            if (!is_array($txs)) {
                Router::json(400, ['error' => 'Neplatný seznam bankovních transakcí.']);
            }
            $matched = 0;
            $now = Router::nowIso();
            $findDoc = $pdo->prepare('SELECT id, total_gross FROM documents WHERE practice_id = ? AND variable_symbol = ? AND paid_at IS NULL LIMIT 1');
            $markPaid = $pdo->prepare('UPDATE documents SET paid_at = ?, bank_match_status = ? WHERE id = ?');
            $insTx = $pdo->prepare('INSERT INTO bank_transactions (id, practice_id, variable_symbol, amount_czk, counterparty_name, booked_at, matched_document_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
            foreach ($txs as $tx) {
                $vs = trim((string)($tx['variableSymbol'] ?? ''));
                $amt = (float)($tx['amountCzk'] ?? 0);
                if ($vs === '' || $amt <= 0) {
                    continue;
                }
                $findDoc->execute([$s['practiceId'], $vs]);
                $doc = $findDoc->fetch();
                $docId = $doc ? (string)$doc['id'] : null;
                if ($doc && abs((float)$doc['total_gross'] - $amt) < 1.0) {
                    $markPaid->execute([$now, 'matched', $docId]);
                    $matched++;
                }
                $insTx->execute([Router::id('bnk'), $s['practiceId'], $vs, $amt, $tx['counterpartyName'] ?? null, (string)($tx['bookedAt'] ?? $now), $docId]);
            }
            Router::json(200, ['ok' => true, 'matchedCount' => $matched]);
        });

        // Export JSON { filename, content } for CSV / Pohoda XML / ISDOC 6.0.2
        $router->add('GET', '/api/v1/m04/export', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');
            $format = strtolower((string)($ctx['query']['format'] ?? 'csv'));
            $docId = trim((string)($ctx['query']['documentId'] ?? ''));

            if ($format === 'isdoc') {
                if ($docId !== '') {
                    $dStmt = $pdo->prepare('SELECT * FROM documents WHERE id = ? AND practice_id = ?');
                    $dStmt->execute([$docId, $s['practiceId']]);
                } else {
                    $dStmt = $pdo->prepare('SELECT * FROM documents WHERE practice_id = ? ORDER BY issued_at DESC LIMIT 1');
                    $dStmt->execute([$s['practiceId']]);
                }
                $doc = $dStmt->fetch();
                if (!$doc) {
                    Router::json(404, ['error' => 'Vybraný doklad pro ISDOC export nebyl nalezen.']);
                }
                $pStmt = $pdo->prepare('SELECT * FROM practices WHERE id = ?');
                $pStmt->execute([$s['practiceId']]);
                $prac = $pStmt->fetch() ?: [];
                $cStmt = $pdo->prepare('SELECT * FROM clients WHERE id = ? AND practice_id = ?');
                $cStmt->execute([$doc['client_id'], $s['practiceId']]);
                $cli = $cStmt->fetch() ?: [];

                $xml = self::buildIsdocXml($doc, $prac, $cli);
                $safeName = preg_replace('/[^a-zA-Z0-9_-]+/', '-', (string)$doc['doc_number']) ?: 'doklad';
                Router::json(200, [
                    'filename' => $safeName . '.isdoc',
                    'content' => $xml,
                ]);
            }

            $stmt = $pdo->prepare('SELECT * FROM documents WHERE practice_id = ? ORDER BY issued_at ASC');
            $stmt->execute([$s['practiceId']]);
            $rows = $stmt->fetchAll();

            if ($format === 'pohoda') {
                $esc = static fn(mixed $v): string => htmlspecialchars((string)($v ?? ''), ENT_XML1 | ENT_QUOTES, 'UTF-8');
                $entries = '';
                foreach ($rows as $r) {
                    $entries .= '  <inv:invoice><inv:invoiceHeader><inv:number><typ:numberRequested>'
                        . $esc($r['doc_number']) . '</typ:numberRequested></inv:number><inv:symVar>'
                        . $esc($r['variable_symbol']) . '</inv:symVar><inv:date>'
                        . substr((string)$r['issued_at'], 0, 10) . '</inv:date></inv:invoiceHeader><inv:invoiceSummary><inv:homeCurrency><typ:priceNone>'
                        . number_format((float)$r['total_net'], 2, '.', '') . '</typ:priceNone><typ:priceHighVAT>'
                        . number_format((float)$r['total_vat'], 2, '.', '') . '</typ:priceHighVAT><typ:priceHighSum>'
                        . number_format((float)$r['total_gross'], 2, '.', '') . '</typ:priceHighSum></inv:homeCurrency></inv:invoiceSummary></inv:invoice>' . "\n";
                }
                Router::json(200, [
                    'filename' => 'vet360-pohoda.xml',
                    'content' => "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<dat:dataPack version=\"2.0\" application=\"Vetivo\">\n{$entries}</dat:dataPack>",
                ]);
            }

            $lines = ['CisloDokladu;Typ;VS;Datum;Zaklad;DPH;Celkem;EET2;Banka'];
            foreach ($rows as $r) {
                $lines[] = implode(';', [
                    $r['doc_number'],
                    $r['doc_type'],
                    $r['variable_symbol'],
                    substr((string)$r['issued_at'], 0, 10),
                    $r['total_net'],
                    $r['total_vat'],
                    $r['total_gross'],
                    $r['eet_status'],
                    $r['bank_match_status'],
                ]);
            }
            Router::json(200, [
                'filename' => 'vet360-ucetnictvi.csv',
                'content' => implode("\n", $lines),
            ]);
        });

        $router->add('GET', '/api/v1/m04/bank-transactions', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M04');
            $stmt = $pdo->prepare('SELECT * FROM bank_transactions WHERE practice_id = ? ORDER BY booked_at DESC');
            $stmt->execute([$s['practiceId']]);
            Router::json(200, ['transactions' => $stmt->fetchAll()]);
        });
    }

    private static function buildIsdocXml(array $doc, array $prac, array $cli): string
    {
        $esc = static fn(mixed $v): string => htmlspecialchars((string)($v ?? ''), ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $isVat = ((int)($prac['is_vat_payer'] ?? 1)) === 1;
        $vatMode = $isVat ? 1 : 0;
        $items = Router::parseJson($doc['items_json'] ?? '[]', []);
        $cliAddr = Router::parseJson($cli['billing_address_json'] ?? '{}', []);
        $uuid = sprintf(
            '%s-%s-%s-%s-%s',
            bin2hex(random_bytes(4)),
            bin2hex(random_bytes(2)),
            bin2hex(random_bytes(2)),
            bin2hex(random_bytes(2)),
            bin2hex(random_bytes(6))
        );

        $linesXml = '';
        $vatGroups = [];
        foreach ($items as $idx => $it) {
            $qty = (float)($it['quantity'] ?? 1);
            $unitPrice = (float)($it['unitPriceNet'] ?? 0);
            $net = round($qty * $unitPrice, 2);
            $rate = $isVat ? (int)($it['vatRate'] ?? 21) : 0;
            $vat = round($net * ($rate / 100.0), 2);
            $gross = round($net + $vat, 2);

            if (!isset($vatGroups[$rate])) {
                $vatGroups[$rate] = ['net' => 0.0, 'vat' => 0.0, 'gross' => 0.0];
            }
            $vatGroups[$rate]['net'] += $net;
            $vatGroups[$rate]['vat'] += $vat;
            $vatGroups[$rate]['gross'] += $gross;

            $lineNo = $idx + 1;
            $unit = $esc($it['unit'] ?? 'ks');
            $linesXml .= "    <InvoiceLine>\n"
                . "      <ID>{$lineNo}</ID>\n"
                . "      <InvoicedQuantity unitCode=\"{$unit}\">" . number_format($qty, 2, '.', '') . "</InvoicedQuantity>\n"
                . "      <LineExtensionAmount>" . number_format($net, 2, '.', '') . "</LineExtensionAmount>\n"
                . "      <LineExtensionAmountTaxInclusive>" . number_format($gross, 2, '.', '') . "</LineExtensionAmountTaxInclusive>\n"
                . "      <LineExtensionTaxAmount>" . number_format($vat, 2, '.', '') . "</LineExtensionTaxAmount>\n"
                . "      <UnitPrice>" . number_format($unitPrice, 2, '.', '') . "</UnitPrice>\n"
                . "      <UnitPriceTaxInclusive>" . number_format($unitPrice * (1 + $rate / 100.0), 2, '.', '') . "</UnitPriceTaxInclusive>\n"
                . "      <ClassifiedTaxCategory><Percent>{$rate}</Percent><VATCalculationMethod>{$vatMode}</VATCalculationMethod></ClassifiedTaxCategory>\n"
                . '      <Item><Description>' . $esc($it['name'] ?? 'Položka') . "</Description></Item>\n"
                . "    </InvoiceLine>\n";
        }

        $taxSubTotalsXml = '';
        foreach ($vatGroups as $rate => $g) {
            $taxSubTotalsXml .= "    <TaxSubTotal>\n"
                . "      <TaxableAmount>" . number_format($g['net'], 2, '.', '') . "</TaxableAmount>\n"
                . "      <TaxAmount>" . number_format($g['vat'], 2, '.', '') . "</TaxAmount>\n"
                . "      <TaxInclusiveAmount>" . number_format($g['gross'], 2, '.', '') . "</TaxInclusiveAmount>\n"
                . "      <TaxCategory><Percent>{$rate}</Percent><VATApplicable>" . ($isVat && $rate > 0 ? 'true' : 'false') . "</VATApplicable></TaxCategory>\n"
                . "    </TaxSubTotal>\n";
        }

        $iban = preg_replace('/\s+/', '', (string)($prac['iban'] ?? 'CZ6508000000192000145399')) ?: '';
        $issuedDate = substr((string)$doc['issued_at'], 0, 10);
        $netStr = number_format((float)$doc['total_net'], 2, '.', '');
        $vatStr = number_format((float)$doc['total_vat'], 2, '.', '');
        $grossStr = number_format((float)$doc['total_gross'], 2, '.', '');
        $payCode = ((string)$doc['payment_method']) === 'cash' ? '10' : '42';

        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
            . "<Invoice xmlns=\"http://isdoc.cz/namespace/2013\" version=\"6.0.2\">\n"
            . "  <DocumentType>1</DocumentType>\n"
            . '  <ID>' . $esc($doc['doc_number']) . "</ID>\n"
            . "  <UUID>{$uuid}</UUID>\n"
            . "  <IssueDate>{$issuedDate}</IssueDate>\n"
            . "  <TaxPointDate>{$issuedDate}</TaxPointDate>\n"
            . "  <VATApplicable>" . ($isVat ? 'true' : 'false') . "</VATApplicable>\n"
            . "  <ElectronicPossibilityAgreementReference>Vetivo</ElectronicPossibilityAgreementReference>\n"
            . "  <LocalCurrencyCode>CZK</LocalCurrencyCode>\n"
            . "  <CurrRate>1</CurrRate>\n"
            . "  <RefCurrRate>1</RefCurrRate>\n"
            . "  <AccountingSupplierParty><Party>\n"
            . '    <PartyIdentification><ID>' . $esc($prac['ico'] ?? '') . "</ID></PartyIdentification>\n"
            . '    <PartyName><Name>' . $esc($prac['name'] ?? 'Vetivo') . "</Name></PartyName>\n"
            . '    <PostalAddress><StreetName>' . $esc($prac['street'] ?? '') . '</StreetName><CityName>' . $esc($prac['city'] ?? '') . '</CityName><PostalZone>' . $esc($prac['zip'] ?? '') . "</PostalZone><Country><IdentificationCode>CZ</IdentificationCode></Country></PostalAddress>\n"
            . '    <PartyTaxScheme><CompanyID>' . $esc($prac['dic'] ?? '') . "</CompanyID><TaxScheme>VAT</TaxScheme></PartyTaxScheme>\n"
            . "  </Party></AccountingSupplierParty>\n"
            . "  <AccountingCustomerParty><Party>\n"
            . '    <PartyIdentification><ID>' . $esc($cli['ico'] ?? '') . "</ID></PartyIdentification>\n"
            . '    <PartyName><Name>' . $esc($cli['display_name'] ?? 'Klient') . "</Name></PartyName>\n"
            . '    <PostalAddress><StreetName>' . $esc($cliAddr['street'] ?? '') . '</StreetName><CityName>' . $esc($cliAddr['city'] ?? '') . '</CityName><PostalZone>' . $esc($cliAddr['zip'] ?? '') . "</PostalZone><Country><IdentificationCode>CZ</IdentificationCode></Country></PostalAddress>\n"
            . "  </Party></AccountingCustomerParty>\n"
            . "  <InvoiceLines>\n{$linesXml}  </InvoiceLines>\n"
            . "  <TaxTotal>\n{$taxSubTotalsXml}    <TaxAmount>{$vatStr}</TaxAmount>\n  </TaxTotal>\n"
            . "  <LegalMonetaryTotal>\n"
            . "    <TaxExclusiveAmount>{$netStr}</TaxExclusiveAmount>\n"
            . "    <TaxInclusiveAmount>{$grossStr}</TaxInclusiveAmount>\n"
            . "    <AlreadyClaimedTaxExclusiveAmount>0.00</AlreadyClaimedTaxExclusiveAmount>\n"
            . "    <AlreadyClaimedTaxInclusiveAmount>0.00</AlreadyClaimedTaxInclusiveAmount>\n"
            . "    <DifferenceTaxExclusiveAmount>{$netStr}</DifferenceTaxExclusiveAmount>\n"
            . "    <DifferenceTaxInclusiveAmount>{$grossStr}</DifferenceTaxInclusiveAmount>\n"
            . "    <PayableRoundingAmount>0.00</PayableRoundingAmount>\n"
            . "    <PaidDepositsAmount>0.00</PaidDepositsAmount>\n"
            . "    <PayableAmount>{$grossStr}</PayableAmount>\n"
            . "  </LegalMonetaryTotal>\n"
            . "  <PaymentMeans>\n    <Payment>\n"
            . "      <PaidAmount>{$grossStr}</PaidAmount>\n"
            . "      <PaymentMeansCode>{$payCode}</PaymentMeansCode>\n"
            . "      <Details>\n"
            . '        <PaymentDueDate>' . $esc($doc['due_date'] ?? $issuedDate) . "</PaymentDueDate>\n"
            . '        <IBAN>' . $esc($iban) . "</IBAN>\n"
            . '        <VariableSymbol>' . $esc($doc['variable_symbol']) . "</VariableSymbol>\n"
            . "      </Details>\n"
            . "    </Payment>\n  </PaymentMeans>\n"
            . "</Invoice>";
    }

    private static function mapDoc(array $r): array
    {
        return [
            'id' => (string)$r['id'],
            'practiceId' => (string)$r['practice_id'],
            'docType' => (string)$r['doc_type'],
            'docNumber' => (string)$r['doc_number'],
            'variableSymbol' => (string)$r['variable_symbol'],
            'clientId' => (string)$r['client_id'],
            'patientId' => $r['patient_id'],
            'visitId' => $r['visit_id'],
            'items' => Router::parseJson($r['items_json'] ?? '[]', []),
            'totalNet' => (float)$r['total_net'],
            'totalVat' => (float)$r['total_vat'],
            'totalGross' => (float)$r['total_gross'],
            'paymentMethod' => (string)$r['payment_method'],
            'isContactPayment' => ((int)$r['is_contact_payment']) === 1,
            'eetStatus' => (string)$r['eet_status'],
            'eetReceiptId' => $r['eet_receipt_id'],
            'spaydQr' => (string)$r['spayd_qr'],
            'dueDate' => $r['due_date'],
            'paidAt' => $r['paid_at'],
            'bankMatchStatus' => (string)$r['bank_match_status'],
            'issuedAt' => (string)$r['issued_at'],
        ];
    }
}
