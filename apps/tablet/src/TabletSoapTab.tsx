import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Sparkles, Syringe } from 'lucide-react';
import { filterAdviceTemplatesForPatient, type Patient } from '@vet360/shared-domain';
import { Badge, Button, Card, Field, Input, Select, Textarea } from '@vet360/ui';
import type { TabletAdviceTemplate, TabletBatch } from './types.js';

export interface SoapSubmitPayload {
  patientId: string;
  diagnosisText: string;
  anamnesis: string;
  clinicalFindings: string;
  therapySummary: string;
  clientInstructions: string;
  privateNotes: string;
  prescriptions: Array<{
    medicineName: string;
    dosage: string;
    frequency: string;
    duration: string;
    batchId?: string;
    catalogItemId?: string;
    quantity?: number;
  }>;
}

export const TabletSoapTab: React.FC<{
  patient: Patient;
  adviceTemplates: TabletAdviceTemplate[];
  batches: TabletBatch[];
  m03Enabled: boolean;
  m04Enabled?: boolean;
  linkedContext?: { key: number; anamnesis?: string; therapy?: string } | null;
  onConsumeLinkedContext?: () => void;
  onSaveVisit: (payload: SoapSubmitPayload) => Promise<{ queued: boolean; visitNumber?: string }>;
  onNavigateTab?: (tab: 'card' | 'history' | 'photos' | 'consent' | 'billing') => void;
}> = ({
  patient,
  adviceTemplates,
  batches,
  m03Enabled,
  m04Enabled = false,
  linkedContext,
  onConsumeLinkedContext,
  onSaveVisit,
  onNavigateTab,
}) => {
  const [diagnosisText, setDiagnosisText] = useState('');
  const [anamnesis, setAnamnesis] = useState('');
  const [clinicalFindings, setClinicalFindings] = useState('');
  const [therapySummary, setTherapySummary] = useState('');
  const [clientInstructions, setClientInstructions] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  const [useBatch, setUseBatch] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [rxDose, setRxDose] = useState('2 ml');
  const [rxFreq, setRxFreq] = useState('2× denně');
  const [rxDur, setRxDur] = useState('5 dní');
  const [rxQty, setRxQty] = useState('1');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setDiagnosisText('');
    setAnamnesis('');
    setClinicalFindings('');
    setTherapySummary('');
    setClientInstructions('');
    setPrivateNotes('');
    setUseBatch(false);
    setSelectedBatchId('');
    setRxDose('2 ml');
    setRxFreq('2× denně');
    setRxDur('5 dní');
    setRxQty('1');
    setError(null);
    setSavedMsg(null);
  }, [patient.id]);

  useEffect(() => {
    if (!linkedContext) return;
    if (linkedContext.anamnesis) {
      setAnamnesis((prev) => (prev.trim() ? `${prev}\n${linkedContext.anamnesis}` : linkedContext.anamnesis!));
    }
    if (linkedContext.therapy) {
      setTherapySummary((prev) => (prev.trim() ? `${prev}\n${linkedContext.therapy}` : linkedContext.therapy!));
    }
    onConsumeLinkedContext?.();
  }, [linkedContext, onConsumeLinkedContext]);

  const speciesTemplates = useMemo(
    () => filterAdviceTemplatesForPatient(adviceTemplates, patient),
    [adviceTemplates, patient]
  );

  const safeBatches = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return batches.filter((b) => {
      if (b.stockQty <= 0) return false;
      if (b.expirationDate && b.expirationDate.slice(0, 10) < todayIso) return false;
      if (patient.isFoodProducing && b.foodProducingAllowed === false) return false;
      return true;
    });
  }, [batches, patient.isFoodProducing]);

  const selectedBatch = safeBatches.find((b) => b.id === selectedBatchId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!diagnosisText.trim()) {
      setError('Vyplňte prosím diagnózu nebo závěr vyšetření.');
      return;
    }
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const prescriptions =
        useBatch && selectedBatch
          ? [
              {
                medicineName: selectedBatch.medicationName,
                dosage: rxDose.trim() || 'dle indikace',
                frequency: rxFreq.trim() || '1× denně',
                duration: rxDur.trim() || '5 dní',
                batchId: selectedBatch.id,
                catalogItemId: selectedBatch.catalogItemId,
                quantity: Math.max(0.1, Number(rxQty) || 1),
              },
            ]
          : [];

      const res = await onSaveVisit({
        patientId: patient.id,
        diagnosisText: diagnosisText.trim(),
        anamnesis: anamnesis.trim(),
        clinicalFindings: clinicalFindings.trim(),
        therapySummary: therapySummary.trim(),
        clientInstructions: clientInstructions.trim(),
        privateNotes: privateNotes.trim(),
        prescriptions,
      });

      setDiagnosisText('');
      setAnamnesis('');
      setClinicalFindings('');
      setTherapySummary('');
      setClientInstructions('');
      setPrivateNotes('');
      setUseBatch(false);
      setSelectedBatchId('');

      setSavedMsg(
        res.queued
          ? 'Záznam vyšetření uložen do offline fronty — odešle se automaticky po obnovení připojení.'
          : `${res.visitNumber ? `Návštěva ${res.visitNumber}` : 'Návštěva'} byla uložena do karty pacienta.`
      );
    } catch (err: any) {
      setError(err?.message ?? 'Uložení vyšetření se nezdařilo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {error && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 12,
            background: '#ffecee',
            color: '#b51d37',
            fontSize: 14.5,
            fontWeight: 500,
          }}
        >
          {error}
        </div>
      )}

      {savedMsg && (
        <Card tone="mint">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, color: 'var(--vet-brand-green)' }}>
              <CheckCircle2 size={18} />
              <span>{savedMsg}</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {onNavigateTab && (
                <>
                  <Button type="button" variant="secondary" size="sm" onClick={() => onNavigateTab('consent')}>
                    Souhlas a podpis
                  </Button>
                  {m04Enabled && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => onNavigateTab('billing')}>
                      Vystavit doklad
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card title={`SOAP záznam · ${patient.name} (${patient.speciesName})`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Field label="Diagnóza / pracovní závěr" required>
            <Input
              value={diagnosisText}
              onChange={(e) => setDiagnosisText(e.target.value)}
              placeholder="Např. Otitis externa dextra, kontrolní vakcinace…"
              required
            />
          </Field>

          <Field label="Anamnéza">
            <Textarea
              rows={3}
              style={{ minHeight: 92 }}
              fieldHint="Anamnéza"
              value={anamnesis}
              onChange={(e) => setAnamnesis(e.target.value)}
              placeholder="Průběh obtíží, příjem krmiva, předchozí průběh…"
            />
          </Field>

          <Field label="Klinický nález">
            <Textarea
              rows={3}
              style={{ minHeight: 92 }}
              fieldHint="Klinický nález"
              value={clinicalFindings}
              onChange={(e) => setClinicalFindings(e.target.value)}
              placeholder="Teplota, tep, dech, sliznice, palpace, auskultace…"
            />
          </Field>

          <Field label="Provedená terapie">
            <Textarea
              rows={3}
              style={{ minHeight: 88 }}
              fieldHint="Provedená terapie"
              value={therapySummary}
              onChange={(e) => setTherapySummary(e.target.value)}
              placeholder="Výplach, injekční aplikace, ošetření rány…"
            />
          </Field>
        </div>
      </Card>

      {m03Enabled && (
        <Card
          title="Podané / vydané léčivo ze skladu"
          action={
            <Button
              type="button"
              variant={useBatch ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => {
                setUseBatch((v) => !v);
                if (!selectedBatchId && safeBatches[0]) setSelectedBatchId(safeBatches[0].id);
              }}
            >
              <Syringe size={14} /> {useBatch ? 'Odebrat medikaci' : 'Přidat lék ze šarže'}
            </Button>
          }
        >
          {!useBatch ? (
            <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
              Volitelné: vyberte konkrétní šarži pro odepsání z ordinace nebo terénního skladu.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <Field label="Šarže léčiva">
                <Select value={selectedBatchId} onChange={(e) => setSelectedBatchId(e.target.value)}>
                  <option value="">Vyberte šarži…</option>
                  {safeBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.medicationName} · šarže {b.batchNumber} ({b.stockQty} {b.unit}
                      {b.locationName ? `, ${b.locationName}` : ''})
                    </option>
                  ))}
                </Select>
              </Field>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12 }}>
                <Field label="Množství">
                  <Input
                    type="number"
                    min="0.1"
                    step="0.5"
                    value={rxQty}
                    onChange={(e) => setRxQty(e.target.value)}
                  />
                </Field>
                <Field label="Dávka">
                  <Input value={rxDose} onChange={(e) => setRxDose(e.target.value)} placeholder="2 ml" />
                </Field>
                <Field label="Frekvence">
                  <Input value={rxFreq} onChange={(e) => setRxFreq(e.target.value)} placeholder="2× denně" />
                </Field>
                <Field label="Délka">
                  <Input value={rxDur} onChange={(e) => setRxDur(e.target.value)} placeholder="5 dní" />
                </Field>
              </div>
            </div>
          )}
        </Card>
      )}

      <Card title="Pokyny pro majitele a poznámky">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {speciesTemplates.length > 0 && (
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={14} color="#009260" /> Šablony pokynů pro {patient.speciesName}:
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {speciesTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className="vet-filter-pill"
                    onClick={() =>
                      setClientInstructions((prev) =>
                        prev.trim() ? `${prev}\n\n${tpl.body}` : tpl.body
                      )
                    }
                  >
                    + {tpl.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Field label="Pokyny pro majitele (zobrazí se v portálu)">
            <Textarea
              rows={3}
              style={{ minHeight: 96 }}
              fieldHint="Pokyny pro majitele"
              value={clientInstructions}
              onChange={(e) => setClientInstructions(e.target.value)}
              placeholder="Režim, kontrola, ochranné lhůty…"
            />
          </Field>

          <Field label="Interní poznámka (pouze pro praxi)">
            <Textarea
              rows={2}
              style={{ minHeight: 74 }}
              fieldHint="Interní poznámka"
              value={privateNotes}
              onChange={(e) => setPrivateNotes(e.target.value)}
              placeholder="Soukromá poznámka…"
            />
          </Field>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <Badge tone="neutral">{patient.isFoodProducing ? 'Potravinový pacient' : 'Nepotravinové'}</Badge>
            <Button type="submit" disabled={saving}>
              {saving ? 'Ukládám…' : 'Uložit vyšetření'}
            </Button>
          </div>
        </div>
      </Card>
    </form>
  );
};
