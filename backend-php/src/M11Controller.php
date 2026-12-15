<?php
declare(strict_types=1);

namespace Vet360;

use PDO;

final class M11Controller
{
    public static function register(Router $router): void
    {
        $router->add('POST', '/api/v1/m11/parse-lab-report', static function (array $ctx): void {
            /** @var PDO $pdo */
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M11');

            $rawText = $ctx['body']['rawText'] ?? null;
            if (!is_string($rawText) || trim($rawText) === '') {
                Router::json(400, ['error' => 'Vložte prosím text laboratorní zprávy.']);
            }

            $fallback = self::parseLabFallback($rawText);
            $geminiKey = Router::resolvePracticeGeminiKey($pdo, $s['practiceId']);
            if ($geminiKey !== '' && function_exists('curl_init')) {
                $gemini = self::callGeminiLabReport($rawText, $geminiKey);
                if ($gemini !== null) {
                    Router::json(200, $gemini);
                }
            }
            Router::json(200, $fallback);
        });

        $router->add('POST', '/api/v1/m11/clinical-advice', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M11');
            $speciesCode = strtoupper(trim((string)($ctx['body']['speciesCode'] ?? 'PES')));
            $symptoms = trim((string)($ctx['body']['symptoms'] ?? ''));

            $alerts = [];
            if ($speciesCode === 'KOC') {
                $alerts[] = 'Kočky nesmí dostávat paracetamol ani permetrinové spot-on přípravky.';
            } elseif ($speciesCode === 'PES') {
                $alerts[] = 'U plemen s predispozicí MDR1 (kolie, australský ovčák) hlídejte dávkování makrocyklických laktonů.';
            } elseif ($speciesCode === 'KON') {
                $alerts[] = 'U koní před podáním NSAID vždy zkontrolujte stav hydratace a zapsání do průkazu.';
            }

            Router::json(200, [
                'speciesSafetyAlerts' => $alerts,
                'differentialDiagnoses' => $symptoms !== ''
                    ? ["Zhodnoťte hydrataci, tělesnou teplotu a biochemii vzhledem k příznakům: {$symptoms}."]
                    : ['Doplňte klinické příznaky pro upřesnění diferenciální diagnostiky.'],
                'recommendedObservationHours' => 12,
                'references' => [
                    ['title' => 'ÚSKVBL ČR – Registr veterinárních léčivých přípravků', 'source' => 'ÚSKVBL ČR', 'url' => 'https://www.uskvbl.cz'],
                    ['title' => 'WSAVA Global Clinical Guidelines', 'source' => 'WSAVA', 'url' => 'https://wsava.org/global-guidelines/'],
                ],
            ]);
        });

        $router->add('POST', '/api/v1/m11/polish-text', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M11');
            $text = trim((string)($ctx['body']['text'] ?? ''));
            $polished = preg_replace('/\s+/', ' ', $text) ?: $text;
            $source = 'deterministic-fallback';

            $geminiKey = Router::resolvePracticeGeminiKey($pdo, $s['practiceId']);
            if ($geminiKey !== '' && $text !== '') {
                $prompt = "Uprav následující veterinární klinický záznam do čisté, odborné češtiny bez překlepů, ale neměň žádná fakta, dávky ani hodnoty. Vrať pouze výsledný text bez úvodu:\n\n" . $text;
                $res = Router::callGeminiText($geminiKey, $prompt, 15);
                if ($res !== null) {
                    $polished = $res;
                    $source = 'gemini-live';
                }
            }
            Router::json(200, ['text' => $polished, 'polishedText' => $polished, 'source' => $source]);
        });

        $router->add('POST', '/api/v1/m11/extract-dictation', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M11');
            $text = trim((string)($ctx['body']['rawText'] ?? $ctx['body']['text'] ?? ''));
            if ($text === '') {
                Router::json(400, ['error' => 'Zadejte prosím nadiktovaný text.']);
            }
            $batch = null;
            if (preg_match('/(?:šarž\w*|lot)\s*[:#]?\s*([A-Z0-9-]{3,20})/iu', $text, $m) === 1) {
                $batch = $m[1];
            }

            $geminiKey = Router::resolvePracticeGeminiKey($pdo, $s['practiceId']);
            if ($geminiKey !== '') {
                $prompt = "Z následujícího diktátu veterinárního lékaře strukturovaně vytěž SOAP záznam do JSON objektu s klíči:\n"
                    . '{"anamnesis": string, "clinicalFindings": string, "diagnosisText": string, "therapySummary": string, "suggestedBatchNumber": string|null, "confidence": "high"|"medium"|"low"}\n'
                    . "Nevymýšlej žádné údaje, které v diktátu nejsou. Diktát:\n" . $text;
                $gem = Router::callGeminiJson($geminiKey, $prompt, 20);
                if (is_array($gem)) {
                    Router::json(200, [
                        'source' => 'gemini-live',
                        'anamnesis' => (string)($gem['anamnesis'] ?? ''),
                        'clinicalFindings' => (string)($gem['clinicalFindings'] ?? ''),
                        'diagnosisText' => (string)($gem['diagnosisText'] ?? ''),
                        'therapySummary' => (string)($gem['therapySummary'] ?? ''),
                        'suggestedBatchNumber' => $gem['suggestedBatchNumber'] ?? $batch,
                        'confidence' => (string)($gem['confidence'] ?? 'high'),
                        'needsReview' => true,
                    ]);
                }
            }

            Router::json(200, [
                'source' => 'deterministic-fallback',
                'anamnesis' => $text,
                'clinicalFindings' => '',
                'diagnosisText' => 'Klinické vyšetření (z diktátu)',
                'therapySummary' => '',
                'suggestedBatchNumber' => $batch,
                'confidence' => 'medium',
                'needsReview' => true,
            ]);
        });

        $router->add('POST', '/api/v1/m11/scan-stock-intake', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M11');
            $text = trim((string)($ctx['body']['rawText'] ?? $ctx['body']['text'] ?? ''));
            if ($text === '') {
                Router::json(400, ['error' => 'Vložte text dodacího listu nebo krabičky léčiva.']);
            }
            Router::json(200, ['source' => 'deterministic-fallback', 'items' => [], 'rawText' => $text]);
        });

        $router->add('POST', '/api/v1/m11/import-external-record', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M11');
            $text = trim((string)($ctx['body']['rawText'] ?? ''));
            Router::json(200, ['source' => 'deterministic-fallback', 'summary' => $text, 'needsReview' => true]);
        });

        $router->add('POST', '/api/v1/m11/copilot', static function (array $ctx): void {
            $pdo = $ctx['pdo'];
            $s = Auth::requireClinicalStaff($pdo);
            Router::requireModule($pdo, $s['practiceId'], 'M11');
            $msg = trim((string)($ctx['body']['message'] ?? ''));
            if ($msg === '') {
                Router::json(400, ['error' => 'Zadejte dotaz pro klinického asistenta.']);
            }

            $geminiKey = Router::resolvePracticeGeminiKey($pdo, $s['practiceId']);
            if ($geminiKey !== '') {
                $prompt = "Jsi odborný český veterinární asistent v terénu (Vetivo). Odpověz stručně, přehledně a prakticky česky. "
                    . "Vrať POUZE JSON objekt: {\"reply\": string, \"intents\": string[], \"warnings\": string[], "
                    . "\"visitDraft\": {\"anamnesis\": string, \"clinicalFindings\": string, \"diagnosisText\": string, \"therapySummary\": string}|null}.\n"
                    . "Zpráva od veterináře:\n" . $msg;
                $gem = Router::callGeminiJson($geminiKey, $prompt, 22);
                if (is_array($gem) && !empty($gem['reply'])) {
                    Router::json(200, [
                        'source' => 'gemini-live',
                        'reply' => (string)$gem['reply'],
                        'intents' => is_array($gem['intents'] ?? null) ? $gem['intents'] : ['clinical_note'],
                        'warnings' => is_array($gem['warnings'] ?? null) ? $gem['warnings'] : [],
                        'visitDraft' => is_array($gem['visitDraft'] ?? null) ? $gem['visitDraft'] : null,
                    ]);
                }
            }

            Router::json(200, [
                'source' => 'deterministic-fallback',
                'reply' => 'Požadavek byl zpracován v lokálním režimu: ' . $msg,
                'intents' => ['clinical_note'],
                'warnings' => ['Pro plné AI odpovědi zadejte v Nastavení → AI asistent svůj vlastní Google Gemini API klíč.'],
            ]);
        });
    }

    private static function callGeminiLabReport(string $rawText, string $apiKey): ?array
    {
        $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' . rawurlencode($apiKey);
        $prompt = 'Vytěž laboratorní parametry z veterinární zprávy do JSON { parameters: [{ analyte, value, unit, refRange, status: "low"|"normal"|"high", sourceQuote, confidence: "high"|"medium"|"low", needsReview }], clinicalSummary, warnings }. Každou hodnotu podlož přesnou doslovnou citací řádku v sourceQuote: ' . $rawText;
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode([
                'contents' => [['parts' => [['text' => $prompt]]]],
                'generationConfig' => ['responseMimeType' => 'application/json'],
            ], JSON_UNESCAPED_UNICODE),
            CURLOPT_SSL_VERIFYPEER => true,
        ]);
        $resp = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if (!is_string($resp) || $code < 200 || $code >= 300) {
            return null;
        }
        $outer = json_decode($resp, true);
        $txt = $outer['candidates'][0]['content']['parts'][0]['text'] ?? null;
        if (!is_string($txt)) {
            return null;
        }
        $parsed = json_decode($txt, true);
        if (!is_array($parsed) || !is_array($parsed['parameters'] ?? null)) {
            return null;
        }

        $sanitized = [];
        foreach ($parsed['parameters'] as $p) {
            if (!is_array($p)) {
                continue;
            }
            $analyte = trim((string)($p['analyte'] ?? ''));
            $quote = trim((string)($p['sourceQuote'] ?? ''));
            if ($analyte === '' || !is_numeric($p['value'] ?? null) || $quote === '' || !str_contains($rawText, $quote)) {
                continue;
            }
            $status = in_array($p['status'] ?? '', ['low', 'high'], true) ? (string)$p['status'] : 'normal';
            $conf = in_array($p['confidence'] ?? '', ['high', 'medium', 'low'], true) ? (string)$p['confidence'] : 'medium';
            $sanitized[] = [
                'analyte' => $analyte,
                'value' => (float)$p['value'],
                'unit' => trim((string)($p['unit'] ?? '')),
                'refRange' => trim((string)($p['refRange'] ?? '—')),
                'status' => $status,
                'sourceQuote' => $quote,
                'confidence' => $conf,
                'needsReview' => !empty($p['needsReview']) || $status !== 'normal' || $conf !== 'high',
            ];
        }
        if (count($sanitized) === 0) {
            return null;
        }
        $abnormal = count(array_filter($sanitized, static fn(array $p): bool => $p['status'] !== 'normal'));
        return [
            'source' => 'gemini-live',
            'parameters' => $sanitized,
            'abnormalCount' => $abnormal,
            'clinicalSummary' => (string)($parsed['clinicalSummary'] ?? 'Analyzováno ' . count($sanitized) . ' parametrů.'),
            'warnings' => is_array($parsed['warnings'] ?? null) && count($parsed['warnings']) > 0
                ? array_values(array_map('strval', $parsed['warnings']))
                : ['Hodnoty vyžadují závěrečné klinické zhodnocení veterinárním lékařem.'],
        ];
    }

    private static function parseLabFallback(string $rawText): array
    {
        $rules = [
            ['ALT (GPT)', '/\b(?:alt|gpt)\b/i', 'U/l', 10.0, 100.0],
            ['AST (GOT)', '/\b(?:ast|got)\b/i', 'U/l', 10.0, 90.0],
            ['ALP', '/\b(?:alp|alkalická fosfatáza|alkalicka fosfataza)\b/i', 'U/l', 20.0, 150.0],
            ['GGT', '/\bggt\b/i', 'U/l', 0.0, 12.0],
            ['Urea (Močovina)', '/\b(?:urea|močovina|mocovina|bun)\b/i', 'mmol/l', 3.3, 9.2],
            ['Kreatinin (CREA)', '/\b(?:crea|kreatinin|creatinine)\b/i', 'µmol/l', 44.0, 159.0],
            ['Glukóza (GLU)', '/\b(?:glu|glukóza|glukoza|glucose)\b/i', 'mmol/l', 3.9, 6.7],
            ['Celková bílkovina (TP)', '/\b(?:tp|celková bílkovina|celkova bilkovina)\b/i', 'g/l', 54.0, 75.0],
            ['Albumin (ALB)', '/\b(?:alb|albumin)\b/i', 'g/l', 25.0, 40.0],
            ['CRP', '/\bcrp\b/i', 'mg/l', 0.0, 10.0],
            ['WBC (Leukocyty)', '/\b(?:wbc|leukocyty)\b/i', '×10⁹/l', 6.0, 17.0],
            ['RBC (Erytrocyty)', '/\b(?:rbc|erytrocyty)\b/i', '×10¹²/l', 5.5, 8.5],
            ['HGB (Hemoglobin)', '/\b(?:hgb|hemoglobin)\b/i', 'g/l', 120.0, 180.0],
            ['HCT (Hematokrit)', '/\b(?:hct|hematokrit)\b/i', 'l/l', 0.37, 0.55],
            ['PLT (Trombocyty)', '/\b(?:plt|trombocyty)\b/i', '×10⁹/l', 150.0, 500.0],
            ['T4 (Tyroxin)', '/\b(?:tt4|t4|tyroxin)\b/i', 'nmol/l', 13.0, 51.0],
        ];

        $lines = array_values(array_filter(explode("\n", str_replace(["\r\n", "\r"], "\n", $rawText)), static fn($l) => trim($l) !== ''));
        $params = [];
        $seen = [];

        foreach ($lines as $rawLine) {
            $line = trim($rawLine);
            foreach ($rules as [$name, $alias, $defUnit, $defMin, $defMax]) {
                if (isset($seen[$name]) || preg_match($alias, $line) !== 1) {
                    continue;
                }
                $clean = preg_replace($alias, '', $line) ?? $line;
                $clean = preg_replace(['/\b\d{4}-\d{1,2}-\d{1,2}\b/', '/\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/'], ' ', $clean) ?? $clean;
                $rangeMatch = [];
                $hasRange = preg_match('/(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)/', $clean, $rangeMatch) === 1;
                $noRange = $hasRange ? str_replace($rangeMatch[0], ' ', $clean) : $clean;
                $noRange = preg_replace('/\([^)]*°C[^)]*\)/i', ' ', $noRange) ?? $noRange;

                $numMatch = [];
                if (preg_match('/(\d+(?:[.,]\d+)?)\s*([a-zA-Zµ%\/\d]*)/u', $noRange, $numMatch) !== 1) {
                    continue;
                }
                $val = (float)str_replace(',', '.', $numMatch[1]);
                $unit = trim($numMatch[2] ?: $defUnit);
                if ($unit === '' || ctype_digit($unit) || $unit === 'H' || $unit === 'L') {
                    $unit = $defUnit;
                }

                $min = $defMin;
                $max = $defMax;
                $refInline = false;
                if ($hasRange) {
                    $pMin = (float)str_replace(',', '.', $rangeMatch[1]);
                    $pMax = (float)str_replace(',', '.', $rangeMatch[2]);
                    if ($pMax > $pMin) {
                        $min = $pMin;
                        $max = $pMax;
                        $refInline = true;
                    }
                }

                $isHigh = preg_match('/\b(?:high|vysok[ýé]|zvýšen\w*)\b/iu', $line) === 1
                    || preg_match('/(?:^|\s)H(?=\s|$|\))/', $line) === 1
                    || preg_match('/(?:^|\s)\+\+?(?=\s|$|\))/', $line) === 1;
                $isLow = preg_match('/\b(?:low|nízk[ýé]|snížen\w*)\b/iu', $line) === 1
                    || preg_match('/(?:^|\s)L(?=\s|$|\))/', $line) === 1;

                $status = 'normal';
                if ($val < $min) {
                    $status = 'low';
                } elseif ($val > $max) {
                    $status = 'high';
                } elseif ($isHigh) {
                    $status = 'high';
                } elseif ($isLow) {
                    $status = 'low';
                }

                $seen[$name] = true;
                $params[] = [
                    'analyte' => $name,
                    'value' => $val,
                    'unit' => $unit,
                    'refRange' => "{$min}–{$max}",
                    'status' => $status,
                    'sourceQuote' => $line,
                    'confidence' => $refInline ? 'high' : 'medium',
                    'needsReview' => $status !== 'normal' || !$refInline,
                ];
                break;
            }
        }

        $abnormal = count(array_filter($params, static fn(array $p): bool => $p['status'] !== 'normal'));
        $warnings = count($params) === 0
            ? ['V textu nebyly rozpoznány standardní biochemické ani hematologické parametry.']
            : ['Hodnoty s vyznačeným rozsahem vyžadují závěrečné klinické zhodnocení veterinárním lékařem.'];

        return [
            'source' => 'deterministic-fallback',
            'parameters' => $params,
            'abnormalCount' => $abnormal,
            'clinicalSummary' => count($params) === 0
                ? 'Nepodařilo se vytěžit žádné laboratorní hodnoty.'
                : ($abnormal === 0
                    ? 'Analyzováno ' . count($params) . ' laboratorních parametrů — všechny v referenčním rozmezí.'
                    : 'Z ' . count($params) . " parametrů zjištěna odchylka ({$abnormal}×)."),
            'warnings' => $warnings,
        ];
    }
}
