import React, { useRef, useState } from 'react';
import { Copy, Sparkles, Upload } from 'lucide-react';
import type { Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  formatDateCz,
  PageHeader,
  Select,
  Textarea,
  UnderlineTabs,
  type createApiClient,
} from '@vet360/ui';
import type {
  ClinicalAdviceResponse,
  ExternalRecordIngestion,
  ExtractedVisitDraft,
  ScannedStockIntakeItem,
} from './types.js';
import type { GroundedLabReportResult } from './labReportParser.js';

const SAMPLE_LAB_TEXT = [
  'Laboratoř VETLAB s.r.o. – Výsledek vyšetření',
  'ALT (GPT)     184    U/l       (10 - 100)     H',
  'ALP           210    U/l       (20 - 150)     H',
  'Urea          6.4    mmol/l    (3.3 - 9.2)',
  'Kreatinin     198    umol/l    (44 - 159)     H',
  'Glukoza       5.1    mmol/l    (3.9 - 6.7)',
  'WBC           19.4   10^9/l    (6.0 - 17.0)   H',
  'HCT           0.44   l/l       (0.37 - 0.55)',
].join('\n');

export const AiAssistantWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  patients: Patient[];
}> = ({ api, patients }) => {
  const [subTab, setSubTab] = useState<'dictation' | 'intake' | 'external' | 'lab' | 'advice'>('dictation');

  const [dictation, setDictation] = useState(
    'Vyšetření klisny Bety, mírná kolika, teplota 38,1, podáno 10 ml Buscopanu, šarže 25B14, výjezdné pásmo 2.'
  );
  const [extracted, setExtracted] = useState<ExtractedVisitDraft | null>(null);

  const [intakeText, setIntakeText] = useState(
    'Meloxidyl 1,5 mg/ml šarže MEL-991 exp. 2028-04-30 5 bal\nBuscopan compositum šarže 26A02 exp. 15.09.2028 10 ks'
  );
  const [intakeItems, setIntakeItems] = useState<ScannedStockIntakeItem[]>([]);

  const [extText, setExtText] = useState('');
  const [extResult, setExtResult] = useState<ExternalRecordIngestion | null>(null);

  const [patientId, setPatientId] = useState(patients[0]?.id ?? '');
  const [advice, setAdvice] = useState<ClinicalAdviceResponse | null>(null);

  const [labText, setLabText] = useState(SAMPLE_LAB_TEXT);
  const [labResult, setLabResult] = useState<GroundedLabReportResult | null>(null);
  const [labLoading, setLabLoading] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [labCopied, setLabCopied] = useState(false);
  const labFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExtractDictation = async () => {
    const res = await api.post<ExtractedVisitDraft>('/api/v1/m11/extract-dictation', {
      transcript: dictation,
    });
    setExtracted(res);
  };

  const handleScanIntake = async () => {
    const res = await api.post<{ items: ScannedStockIntakeItem[] }>(
      '/api/v1/m11/scan-stock-intake',
      { rawText: intakeText }
    );
    setIntakeItems(res.items);
  };

  const handleIngestExternal = async () => {
    const res = await api.post<ExternalRecordIngestion>('/api/v1/m11/import-external-record', {
      rawText: extText,
    });
    setExtResult(res);
  };

  const handleClinicalAdvice = async () => {
    const pat = patients.find((p) => p.id === patientId) ?? patients[0];
    const res = await api.post<ClinicalAdviceResponse>('/api/v1/m11/clinical-advice', {
      speciesCode: pat?.speciesCode ?? 'PES',
      symptoms: dictation,
    });
    setAdvice(res);
  };

  const handleParseLabReport = async () => {
    if (!labText.trim() || labLoading) return;
    setLabLoading(true);
    setLabError(null);
    setLabCopied(false);
    try {
      const res = await api.post<GroundedLabReportResult>('/api/v1/m11/parse-lab-report', {
        rawText: labText,
      });
      setLabResult(res);
    } catch (err: any) {
      setLabError(err?.message ?? 'Nepodařilo se vytěžit laboratorní zprávu.');
    } finally {
      setLabLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="AI asistent"
        subtitle="Volitelný a kdykoli vypínatelný modul M11. Každý návrh vyžaduje potvrzení lékařky."
      />

      <UnderlineTabs
        activeId={subTab}
        onChange={(id) => setSubTab(id as any)}
        tabs={[
          { id: 'dictation', label: 'Diktování návštěvy' },
          { id: 'intake', label: 'AI příjem z krabičky / dodáku' },
          { id: 'external', label: 'Import cizí zprávy' },
          { id: 'lab', label: 'Čtečka laboratorních výsledků' },
          { id: 'advice', label: 'Klinická doporučení' },
        ]}
      />

      {subTab === 'dictation' && (
        <Card
          title="Diktování průběhu návštěvy"
          subtitle="Převod hlasového přepisu na strukturovaný SOAP záznam, šarži a pásmo výjezdného."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Field label="Nadiktovaný přepis nebo poznámka">
              <Textarea
                rows={5}
                style={{ minHeight: 150 }}
                value={dictation}
                onChange={(e) => setDictation(e.target.value)}
              />
            </Field>
            <div>
              <Button onClick={handleExtractDictation}>
                <Sparkles size={15} /> Vytěžit strukturovaný návrh
              </Button>
            </div>
            {extracted && (
              <Card tone="mint">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14.5 }}>
                  <div>
                    <Badge tone="info">
                      Zdroj:{' '}
                      {extracted.source === 'deterministic-fallback'
                        ? 'Lokální analýza (bez cloudu)'
                        : 'AI model (Gemini)'}
                    </Badge>
                  </div>
                  <div><strong>Nález:</strong> {extracted.clinicalFindings}</div>
                  <div><strong>Diagnóza:</strong> {extracted.diagnosisText}</div>
                  <div><strong>Terapie:</strong> {extracted.therapySummary}</div>
                  <div>
                    <strong>Šarže / Výjezd:</strong> {extracted.suggestedBatchNumber ?? '—'} ·{' '}
                    {extracted.suggestedVisitFeeCode}
                  </div>
                  {extracted.warnings.map((w, idx) => (
                    <Badge key={idx} tone="warning">
                      {w}
                    </Badge>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </Card>
      )}

      {subTab === 'intake' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card
            title="AI příjem léků z krabičky nebo dodacího listu"
            subtitle="Automatické párování na český registr ÚSKVBL."
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Field label="Text krabičky / dodacího listu">
                <Textarea
                  rows={5}
                  style={{ minHeight: 150 }}
                  value={intakeText}
                  onChange={(e) => setIntakeText(e.target.value)}
                />
              </Field>
              <div>
                <Button onClick={handleScanIntake}>
                  <Sparkles size={15} /> Rozpoznat přípravky, šarže a expirace
                </Button>
              </div>
            </div>
          </Card>

          {intakeItems.length > 0 && (
            <DataTable
              rows={intakeItems}
              rowKey={(i) => `${i.medicationQuery}-${i.batchNumber}`}
              columns={[
                { key: 'q', header: 'Rozpoznaný text', render: (i) => i.medicationQuery },
                { key: 'u', header: 'Spárováno v ÚSKVBL', render: (i) => i.matchedUskvblName ?? 'Doplnit ručně' },
                { key: 'b', header: 'Šarže', numeric: true, render: (i) => <strong>{i.batchNumber}</strong> },
                { key: 'e', header: 'Expirace', numeric: true, render: (i) => formatDateCz(i.expirationDate) },
                { key: 'qty', header: 'Množství', numeric: true, render: (i) => `${i.quantity} ${i.unit}` },
              ]}
            />
          )}
        </div>
      )}

      {subTab === 'external' && (
        <Card
          title="Import cizí zprávy z jiné kliniky"
          subtitle="Vytěžení alergií a chronických diagnóz do karty pacienta."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Field label="Text zprávy z cizí kliniky">
              <Textarea
                rows={5}
                style={{ minHeight: 150 }}
                value={extText}
                onChange={(e) => setExtText(e.target.value)}
                placeholder="Vložte text nebo zprávu z cizí ordinace (např. alergie na penicilin, diabetes)…"
              />
            </Field>
            <div>
              <Button variant="secondary" onClick={handleIngestExternal}>
                Standardizovat do karty pacienta
              </Button>
            </div>
            {extResult && (
              <Card tone="cream">
                <div style={{ fontSize: 14.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div>
                    <strong>Alergie:</strong> {extResult.extractedAllergies.join(', ') || 'Žádné'}
                  </div>
                  <div>
                    <strong>Chronické potíže:</strong>{' '}
                    {extResult.chronicConditions.join(', ') || 'Žádné'}
                  </div>
                </div>
              </Card>
            )}
          </div>
        </Card>
      )}

      {subTab === 'lab' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <Card
            title="Čtečka laboratorních výsledků (Laboklin / Vetlab)"
            subtitle="Zdrojově podložená extrakce biochemie a hematologie s přesnou citací řádku (sourceQuote) a zvýrazněním odchylek."
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <input
                ref={labFileInputRef}
                type="file"
                accept=".txt,.csv,.tsv,.log"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setLabText(await file.text());
                  }
                  e.target.value = '';
                }}
              />
              <Field label="Text nebo export z laboratoře">
                <Textarea
                  rows={7}
                  style={{ minHeight: 165 }}
                  fieldHint="Laboratorní zpráva"
                  value={labText}
                  onChange={(e) => setLabText(e.target.value)}
                  placeholder="Vložte text laboratorní zprávy (ALT, Kreatinin, Urea, WBC, HCT…)…"
                />
              </Field>
              {labError && <Badge tone="danger">{labError}</Badge>}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Button onClick={() => void handleParseLabReport()} disabled={labLoading}>
                  <Sparkles size={15} /> {labLoading ? 'Analyzuji…' : 'Vytěžit parametry s citacemi'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => labFileInputRef.current?.click()}
                >
                  <Upload size={15} /> Nahrát soubor (.txt/.csv)
                </Button>
              </div>
            </div>
          </Card>

          {labResult && (
            <Card
              tone={labResult.abnormalCount > 0 ? 'cream' : 'mint'}
              title={`Výsledek analýzy (${labResult.parameters.length} parametrů · ${labResult.abnormalCount} odchylek)`}
              action={
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (typeof navigator !== 'undefined' && navigator.clipboard) {
                      void navigator.clipboard.writeText(labResult.clinicalSummary);
                      setLabCopied(true);
                    }
                  }}
                >
                  <Copy size={14} /> {labCopied ? 'Zkopírováno' : 'Kopírovat souhrn do nálezu'}
                </Button>
              }
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontWeight: 600 }}>{labResult.clinicalSummary}</div>
                {labResult.warnings.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {labResult.warnings.map((w, i) => (
                      <Badge key={i} tone="warning">
                        {w}
                      </Badge>
                    ))}
                  </div>
                )}
                {labResult.parameters.length > 0 && (
                  <DataTable
                    rows={labResult.parameters}
                    rowKey={(p) => `${p.analyte}-${p.sourceQuote}`}
                    columns={[
                      { key: 'a', header: 'Parametr', render: (p) => <strong>{p.analyte}</strong> },
                      {
                        key: 'v',
                        header: 'Hodnota',
                        numeric: true,
                        render: (p) => (
                          <strong className="tabular-nums">
                            {p.value} {p.unit}
                          </strong>
                        ),
                      },
                      { key: 'ref', header: 'Ref. rozmezí', numeric: true, render: (p) => p.refRange },
                      {
                        key: 'st',
                        header: 'Hodnocení',
                        render: (p) => (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                            <Badge tone={p.status === 'normal' ? 'success' : p.status === 'high' ? 'danger' : 'warning'}>
                              {p.status === 'high' ? 'Zvýšeno' : p.status === 'low' ? 'Sníženo' : 'Norma'}
                            </Badge>
                            {p.needsReview && <Badge tone="warning">Ověřit</Badge>}
                            <Badge tone="neutral">
                              {p.confidence === 'high' ? 'Vysoká jistota' : p.confidence === 'medium' ? 'Střední jistota' : 'Nízká jistota'}
                            </Badge>
                          </div>
                        ),
                      },
                      {
                        key: 'quote',
                        header: 'Doslovná citace zdroje',
                        render: (p) => (
                          <code style={{ color: 'var(--vet-text-muted)' }}>
                            {p.sourceQuote}
                          </code>
                        ),
                      },
                    ]}
                  />
                )}
              </div>
            </Card>
          )}
        </div>
      )}

      {subTab === 'advice' && (
        <Card
          title="Klinická doporučení se skutečnými zdroji"
          subtitle="Druhově specifická upozornění a diferenciální diagnostika."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Field label="Pacient">
              <Select value={patientId} onChange={(e) => setPatientId(e.target.value)}>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.speciesName})
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <Button variant="secondary" onClick={handleClinicalAdvice}>
                Získat odborné podněty
              </Button>
            </div>
            {advice && (
              <Card tone="mint">
                <div style={{ fontSize: 14.5, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {advice.speciesSafetyAlerts.map((a, i) => (
                      <Badge key={i} tone="danger">
                        {a}
                      </Badge>
                    ))}
                  </div>
                  <div>
                    <strong>Diferenciální diagnózy:</strong>{' '}
                    {advice.differentialDiagnoses.join(' · ')}
                  </div>
                  <div>
                    <strong>Odborné zdroje:</strong>{' '}
                    {advice.references.map((r) => r.title).join('; ')}
                  </div>
                </div>
              </Card>
            )}
          </div>
        </Card>
      )}
    </div>
  );
};
