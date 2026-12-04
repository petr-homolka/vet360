import React, { useState } from 'react';
import type { Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Select,
  Textarea,
  type createApiClient,
} from '@vet360/ui';
import type {
  ClinicalAdviceResponse,
  ExternalRecordIngestion,
  ExtractedVisitDraft,
  ScannedStockIntakeItem,
} from './types.js';

export const AiAssistantWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  patients: Patient[];
}> = ({ api, patients }) => {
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <Card title="1. Diktování průběhu návštěvy (vyžaduje kontrolu lékařky)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Field label="Nadiktovaný přepis nebo poznámka">
            <Textarea rows={3} value={dictation} onChange={(e) => setDictation(e.target.value)} />
          </Field>
          <div>
            <Button onClick={handleExtractDictation}>Vytěžit strukturovaný návrh</Button>
          </div>
          {extracted && (
            <div style={{ padding: 12, borderRadius: 10, background: 'var(--vet-surface-muted)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Badge tone="info">Zdroj: {extracted.source}</Badge>
              <div><strong>Nález:</strong> {extracted.clinicalFindings}</div>
              <div><strong>Diagnóza:</strong> {extracted.diagnosisText}</div>
              <div><strong>Terapie:</strong> {extracted.therapySummary}</div>
              <div><strong>Šarže / Výjezd:</strong> {extracted.suggestedBatchNumber ?? '—'} · {extracted.suggestedVisitFeeCode}</div>
              {extracted.warnings.map((w, idx) => (
                <Badge key={idx} tone="warning">{w}</Badge>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card title="2. AI příjem léků vyfocením krabičky nebo dodacího listu (napojeno na ÚSKVBL)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Field label="Naskenovaný text krabičky / dodacího listu nebo nahraná fotka">
            <Textarea rows={3} value={intakeText} onChange={(e) => setIntakeText(e.target.value)} />
          </Field>
          <div>
            <Button onClick={handleScanIntake}>Rozpoznat přípravky, šarže a expirace</Button>
          </div>
          {intakeItems.length > 0 && (
            <DataTable
              rows={intakeItems}
              rowKey={(i) => `${i.medicationQuery}-${i.batchNumber}`}
              columns={[
                { key: 'q', header: 'Rozpoznaný text', render: (i) => i.medicationQuery },
                { key: 'u', header: 'Spárováno v ÚSKVBL', render: (i) => i.matchedUskvblName ?? 'Doplnit ručně' },
                { key: 'b', header: 'Šarže', numeric: true, render: (i) => <strong>{i.batchNumber}</strong> },
                { key: 'e', header: 'Expirace', numeric: true, render: (i) => i.expirationDate },
                { key: 'qty', header: 'Množství', numeric: true, render: (i) => `${i.quantity} ${i.unit}` },
              ]}
            />
          )}
        </div>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <Card title="3. AI import cizí zprávy z jiné kliniky">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Textarea
              rows={3}
              value={extText}
              onChange={(e) => setExtText(e.target.value)}
              placeholder="Vložte text nebo zprávu z cizí ordinace (např. alergie na penicilin, diabetes)…"
            />
            <Button variant="secondary" onClick={handleIngestExternal}>
              Standardizovat do karty pacienta
            </Button>
            {extResult && (
              <div style={{ fontSize: '0.9em' }}>
                <div><strong>Alergie:</strong> {extResult.extractedAllergies.join(', ') || 'Žádné'}</div>
                <div><strong>Chronické:</strong> {extResult.chronicConditions.join(', ') || 'Žádné'}</div>
              </div>
            )}
          </div>
        </Card>

        <Card title="4. Klinická doporučení se skutečnými zdroji">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Select value={patientId} onChange={(e) => setPatientId(e.target.value)}>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.speciesName})
                </option>
              ))}
            </Select>
            <Button variant="secondary" onClick={handleClinicalAdvice}>
              Získat odborné podněty
            </Button>
            {advice && (
              <div style={{ fontSize: '0.88em', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {advice.speciesSafetyAlerts.map((a, i) => (
                  <Badge key={i} tone="danger">{a}</Badge>
                ))}
                <div><strong>Diferenciální diagnózy:</strong> {advice.differentialDiagnoses.join(' · ')}</div>
                <div><strong>Zdroje:</strong> {advice.references.map((r) => r.title).join('; ')}</div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
