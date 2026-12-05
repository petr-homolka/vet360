import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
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

export const AiAssistantWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  patients: Patient[];
}> = ({ api, patients }) => {
  const [subTab, setSubTab] = useState<'dictation' | 'intake' | 'external' | 'advice'>('dictation');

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
