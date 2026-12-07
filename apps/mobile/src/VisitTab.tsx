import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ImagePlus,
  Plus,
  Receipt,
  Syringe,
  Trash2,
  Truck,
  Warehouse,
} from 'lucide-react';
import type {
  CatalogItem,
  Client,
  LineItemInput,
  Location,
  Patient,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  Textarea,
} from '@vet360/ui';
import { getBatchStatus, sortBatchesVanFirst, todayIso } from './helpers.js';
import { compressImageFileToDataUrl } from './photoUtils.js';
import type {
  DraftPhotoAttachment,
  MobileAdviceTemplate,
  MobileBatch,
  QuickBillPrefill,
} from './types.js';

interface DraftMedicationLine {
  key: string;
  batchId: string;
  quantity: string;
  dosage: string;
  frequency: string;
  duration: string;
}

export const VisitTab: React.FC<{
  patients: Patient[];
  clients: Client[];
  batches: MobileBatch[];
  locations: Location[];
  catalog: CatalogItem[];
  adviceTemplates: MobileAdviceTemplate[];
  prefillPatientId?: string;
  onSaveVisit: (payload: {
    patientId: string;
    diagnosisText: string;
    anamnesis: string;
    clinicalFindings: string;
    therapySummary: string;
    clientInstructions: string;
    privateNotes: string;
    locationId?: string;
    prescriptions: Array<{
      medicineName: string;
      dosage: string;
      frequency: string;
      duration: string;
      batchId?: string;
      catalogItemId?: string;
      quantity?: number;
    }>;
  }) => Promise<{ queued: boolean; visitId?: string; visitNumber?: string }>;
  onUploadVisitPhotos?: (
    patientId: string,
    visitId: string | undefined,
    photos: DraftPhotoAttachment[]
  ) => Promise<void>;
  onProceedToBilling: (prefill: QuickBillPrefill) => void;
}> = ({
  patients,
  clients,
  batches,
  locations,
  catalog,
  adviceTemplates,
  prefillPatientId,
  onSaveVisit,
  onUploadVisitPhotos,
  onProceedToBilling,
}) => {
  const [patientId, setPatientId] = useState(prefillPatientId ?? patients[0]?.id ?? '');
  const [diagnosisText, setDiagnosisText] = useState('');
  const [anamnesis, setAnamnesis] = useState('');
  const [clinicalFindings, setClinicalFindings] = useState('');
  const [therapySummary, setTherapySummary] = useState('');
  const [clientInstructions, setClientInstructions] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');
  const [medLines, setMedLines] = useState<DraftMedicationLine[]>([]);
  const [photoAttachments, setPhotoAttachments] = useState<DraftPhotoAttachment[]>([]);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedResult, setSavedResult] = useState<{
    queued: boolean;
    visitId?: string;
    visitNumber?: string;
    prefill: QuickBillPrefill;
  } | null>(null);

  useEffect(() => {
    if (prefillPatientId) {
      setPatientId(prefillPatientId);
      setSavedResult(null);
    }
  }, [prefillPatientId]);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const vanLocationIds = useMemo(
    () => new Set(locations.filter((l) => l.type === 'mobile_van').map((l) => l.id)),
    [locations]
  );
  const defaultVanLocationId = useMemo(
    () => locations.find((l) => l.type === 'mobile_van')?.id ?? locations[0]?.id,
    [locations]
  );

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === patientId) ?? null,
    [patientId, patients]
  );
  const selectedOwner = selectedPatient ? clientMap.get(selectedPatient.clientId) : undefined;

  const today = todayIso();
  const availableBatches = useMemo(() => {
    const valid = batches.filter((b) => {
      if (b.stockQty <= 0) return false;
      const st = getBatchStatus(b, today);
      if (st.isExpired || st.isOpenedExpired) return false;
      if (selectedPatient?.isFoodProducing && !b.foodProducingAllowed) return false;
      return true;
    });
    return sortBatchesVanFirst(valid, vanLocationIds);
  }, [batches, selectedPatient?.isFoodProducing, today, vanLocationIds]);

  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);
  const catalogMap = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);

  const addMedLine = () => {
    const first = availableBatches[0];
    if (!first) return;
    setMedLines((prev) => [
      ...prev,
      {
        key: `ml_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        batchId: first.id,
        quantity: '1',
        dosage: `1 ${first.unit}`,
        frequency: 'jednorázově',
        duration: '1 den',
      },
    ]);
  };

  const updateMedLine = (key: string, patch: Partial<DraftMedicationLine>) => {
    setMedLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeMedLine = (key: string) => {
    setMedLines((prev) => prev.filter((l) => l.key !== key));
  };

  const appendTemplate = (body: string) => {
    setClientInstructions((prev) => (prev.trim() ? `${prev.trim()}\n${body}` : body));
  };

  const resetForm = () => {
    setDiagnosisText('');
    setAnamnesis('');
    setClinicalFindings('');
    setTherapySummary('');
    setClientInstructions('');
    setPrivateNotes('');
    setMedLines([]);
    setPhotoAttachments([]);
    setSavedResult(null);
    setError(null);
  };

  const handleAttachPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setPhotoAttachments((prev) => [
        ...prev,
        {
          key: `att_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          dataUrl,
          caption: 'Fotografie z návštěvy',
        },
      ]);
    } catch {
      setError('Fotografii se nepodařilo zpracovat.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId || !diagnosisText.trim()) {
      setError('Vyberte pacienta a zadejte diagnózu.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const prescriptions = medLines
        .map((line) => {
          const batch = batchMap.get(line.batchId);
          if (!batch) return null;
          const qty = Number(line.quantity);
          return {
            medicineName: batch.medicationName,
            dosage: line.dosage.trim() || `${qty || 1} ${batch.unit}`,
            frequency: line.frequency.trim() || 'jednorázově',
            duration: line.duration.trim() || '1 den',
            batchId: batch.id,
            catalogItemId: batch.catalogItemId,
            quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const res = await onSaveVisit({
        patientId,
        diagnosisText: diagnosisText.trim(),
        anamnesis: anamnesis.trim(),
        clinicalFindings: clinicalFindings.trim(),
        therapySummary: therapySummary.trim(),
        clientInstructions: clientInstructions.trim(),
        privateNotes: privateNotes.trim(),
        locationId: defaultVanLocationId,
        prescriptions,
      });

      if (photoAttachments.length > 0 && onUploadVisitPhotos) {
        await onUploadVisitPhotos(patientId, res.visitId, photoAttachments);
        setPhotoAttachments([]);
      }

      const billItems: LineItemInput[] = [];
      const defaultVisitFee = catalog.find((c) => c.itemType === 'VISIT_FEE' && c.isActive);
      if (defaultVisitFee) {
        billItems.push({
          catalogItemId: defaultVisitFee.id,
          code: defaultVisitFee.code,
          name: defaultVisitFee.name,
          itemType: defaultVisitFee.itemType,
          quantity: 1,
          unit: defaultVisitFee.unit,
          unitPriceNet: defaultVisitFee.effectiveSalePriceNet ?? defaultVisitFee.unitPriceNet,
          vatRate: defaultVisitFee.vatRate,
        });
      }
      const defaultProcedure = catalog.find((c) => c.itemType === 'PROCEDURE' && c.isActive);
      if (defaultProcedure) {
        billItems.push({
          catalogItemId: defaultProcedure.id,
          code: defaultProcedure.code,
          name: defaultProcedure.name,
          itemType: defaultProcedure.itemType,
          quantity: 1,
          unit: defaultProcedure.unit,
          unitPriceNet: defaultProcedure.effectiveSalePriceNet ?? defaultProcedure.unitPriceNet,
          vatRate: defaultProcedure.vatRate,
        });
      }
      for (const rx of prescriptions) {
        const cat = rx.catalogItemId ? catalogMap.get(rx.catalogItemId) : undefined;
        if (cat) {
          billItems.push({
            catalogItemId: cat.id,
            code: cat.code,
            name: cat.name,
            itemType: cat.itemType,
            quantity: rx.quantity ?? 1,
            unit: cat.unit,
            unitPriceNet: cat.effectiveSalePriceNet ?? cat.unitPriceNet,
            vatRate: cat.vatRate,
          });
        }
      }

      setSavedResult({
        queued: res.queued,
        visitId: res.visitId,
        visitNumber: res.visitNumber,
        prefill: {
          clientId: selectedPatient?.clientId ?? '',
          patientId,
          visitId: res.visitId,
          items: billItems,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uložení návštěvy se nezdařilo.');
    } finally {
      setSaving(false);
    }
  };

  if (savedResult) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="vet-app-screen-header">
          <div>
            <div className="vet-app-eyebrow">Záznam návštěvy</div>
            <h1 className="vet-app-large-title">Uloženo</h1>
          </div>
        </div>
        <div className="vet-app-surface" style={{ padding: 20, gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#056b4c' }}>
            <CheckCircle2 size={24} />
            <div>
              <strong style={{ fontSize: 17 }}>
                {savedResult.queued ? 'Návštěva uložena do offline fronty' : 'Návštěva uložena'}
              </strong>
              {savedResult.visitNumber && (
                <div className="tabular-nums" style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                  Číslo záznamu: {savedResult.visitNumber}
                </div>
              )}
            </div>
          </div>

          <div style={{ fontSize: 14, color: 'var(--vet-text)' }}>
            Pacient: <strong>{selectedPatient?.name}</strong> · {diagnosisText}
          </div>

          {!savedResult.queued && savedResult.prefill.clientId && (
            <Button style={{ minHeight: 46, borderRadius: 16 }} onClick={() => onProceedToBilling(savedResult.prefill)}>
              <Receipt size={16} />
              Vystavit doklad & QR platbu
              <ArrowRight size={16} />
            </Button>
          )}

          <Button variant="secondary" style={{ borderRadius: 16 }} onClick={resetForm}>
            Zapsat další návštěvu
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Native Large Title */}
      <div className="vet-app-screen-header">
        <div>
          <div className="vet-app-eyebrow">Hlasový SOAP záznam</div>
          <h1 className="vet-app-large-title">Nová návštěva</h1>
        </div>
      </div>

      <div className="vet-app-surface">
        <Field label="Pacient" required>
          <Select
            aria-label="Vybrat pacienta"
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
            searchable
          >
            {patients.map((p) => {
              const owner = clientMap.get(p.clientId);
              return (
                <option
                  key={p.id}
                  value={p.id}
                  data-right={`${p.uid}${owner ? ` · ${owner.displayName}` : ''}`}
                >
                  {p.name} ({p.speciesName})
                </option>
              );
            })}
          </Select>
        </Field>

        {selectedPatient && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {selectedOwner && (
              <Badge tone="neutral">Majitel: {selectedOwner.displayName}</Badge>
            )}
            {selectedPatient.isFoodProducing && (
              <Badge tone="warning">Potravinové zvíře · hlídány lhůty</Badge>
            )}
          </div>
        )}

        {selectedPatient && selectedPatient.clinicalAlerts.length > 0 && (
          <div
            style={{
              background: '#fff1f2',
              border: '1px solid #fecdd3',
              borderRadius: 12,
              padding: '9px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: '#9f1239',
              fontSize: 13.5,
              fontWeight: 600,
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{selectedPatient.clinicalAlerts.map((a) => a.label).join(' · ')}</span>
          </div>
        )}
      </div>

      {/* SOAP Fields with Dictation */}
      <div className="vet-mobile-card" style={{ gap: 14 }}>
        <Field label="Diagnóza / důvod výjezdu" required>
          <Input
            value={diagnosisText}
            onChange={(e) => setDiagnosisText(e.target.value)}
            placeholder="Např. Otitis externa dextra, kolika…"
            required
          />
        </Field>

        <Field label="Anamnéza">
          <Textarea
            rows={3}
            value={anamnesis}
            onChange={(e) => setAnamnesis(e.target.value)}
            placeholder="Nadiktujte nebo napište průběh potíží…"
          />
        </Field>

        <Field label="Klinický nález">
          <Textarea
            rows={3}
            value={clinicalFindings}
            onChange={(e) => setClinicalFindings(e.target.value)}
            placeholder="Teplota, sliznice, poslech, palpace…"
          />
        </Field>

        <Field label="Provedená terapie">
          <Textarea
            rows={2}
            value={therapySummary}
            onChange={(e) => setTherapySummary(e.target.value)}
            placeholder="Výkon, aplikace, ošetření…"
          />
        </Field>

        <Field label="Pokyny pro majitele">
          <Textarea
            rows={3}
            value={clientInstructions}
            onChange={(e) => setClientInstructions(e.target.value)}
            placeholder="Klidový režim, kontrola, ochranná lhůta…"
          />
        </Field>

        {adviceTemplates.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--vet-text-muted)' }}>
              Vložit šablonu pokynů:
            </span>
            <div className="vet-mobile-pill-scroll">
              {adviceTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="vet-mobile-chip"
                  onClick={() => appendTemplate(tpl.body)}
                >
                  + {tpl.title}
                </button>
              ))}
            </div>
          </div>
        )}

        <Field label="Interní poznámka (jen pro praxi)">
          <Textarea
            rows={2}
            value={privateNotes}
            onChange={(e) => setPrivateNotes(e.target.value)}
            placeholder="Interní poznámka pro lékaře, nezobrazuje se majiteli…"
          />
        </Field>
      </div>

      {/* Dispense from Auto / Stock right inside visit */}
      <div className="vet-mobile-card" style={{ gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Syringe size={16} color="#0b996f" />
            <strong style={{ fontSize: 15 }}>Výdej léčiva z Auta / Skladu</strong>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={availableBatches.length === 0}
            onClick={addMedLine}
          >
            <Plus size={14} />
            Přidat lék
          </Button>
        </div>

        {medLines.length === 0 ? (
          <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
            Volitelné: vybrané šarže se po uložení automaticky odečtou ze skladu a zapíšou do lékové knihy.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {medLines.map((line) => {
              const batch = batchMap.get(line.batchId);
              const loc = batch ? locationMap.get(batch.locationId) : undefined;
              const isVan = loc?.type === 'mobile_van';
              return (
                <div
                  key={line.key}
                  style={{
                    background: '#fafafa',
                    border: '1px solid var(--vet-border)',
                    borderRadius: 12,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    {loc ? (
                      <span className={`vet-loc-pill ${isVan ? 'vet-loc-pill-van' : 'vet-loc-pill-warehouse'}`}>
                        {isVan ? <Truck size={13} /> : <Warehouse size={13} />}
                        {loc.name}
                      </span>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => removeMedLine(line.key)}
                      aria-label="Odebrat léčivo"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#b51d37',
                        cursor: 'pointer',
                        padding: 4,
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  <Field label="Šarže léčiva">
                    <Select
                      aria-label="Šarže léčiva"
                      value={line.batchId}
                      onChange={(e) => updateMedLine(line.key, { batchId: e.target.value })}
                      searchable
                    >
                      {availableBatches.map((b) => {
                        const l = locationMap.get(b.locationId);
                        const prefix = l?.type === 'mobile_van' ? 'AUTO' : 'SKLAD';
                        return (
                          <option
                            key={b.id}
                            value={b.id}
                            data-right={`${b.batchNumber} · ${b.stockQty} ${b.unit}`}
                          >
                            [{prefix}] {b.medicationName}
                          </option>
                        );
                      })}
                    </Select>
                  </Field>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <Field label={`Množství (${batch?.unit ?? 'ks'})`}>
                      <Input
                        type="number"
                        step="0.5"
                        min="0.1"
                        value={line.quantity}
                        onChange={(e) => updateMedLine(line.key, { quantity: e.target.value })}
                      />
                    </Field>
                    <Field label="Dávkování">
                      <Input
                        value={line.dosage}
                        onChange={(e) => updateMedLine(line.key, { dosage: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Photo Documentation Attachments for Visit */}
      <div className="vet-app-surface" style={{ gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Camera size={16} color="#6358de" />
            <strong style={{ fontSize: 15 }}>Fotodokumentace ({photoAttachments.length})</strong>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="vet-mobile-chip"
              style={{ background: '#efeefc', color: '#4539c4', fontWeight: 600, boxShadow: 'none' }}
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera size={14} />
              Vyfotit
            </button>
            <button
              type="button"
              className="vet-mobile-chip"
              style={{ background: '#f4f5f7', boxShadow: 'none' }}
              onClick={() => galleryInputRef.current?.click()}
            >
              <ImagePlus size={14} />
              Galerie
            </button>
          </div>
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handleAttachPhoto}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleAttachPhoto}
          />
        </div>

        {photoAttachments.length === 0 ? (
          <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
            Přiložte fotku rány, kožního nálezu nebo RTG přímo z telefonu.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {photoAttachments.map((att) => (
              <div
                key={att.key}
                style={{
                  background: '#f4f5f7',
                  borderRadius: 14,
                  padding: 10,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <img
                  src={att.dataUrl}
                  alt={att.caption}
                  style={{ width: 64, height: 52, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                />
                <Input
                  value={att.caption}
                  onChange={(e) =>
                    setPhotoAttachments((prev) =>
                      prev.map((x) => (x.key === att.key ? { ...x, caption: e.target.value } : x))
                    )
                  }
                  placeholder="Popis fotky…"
                />
                <button
                  type="button"
                  onClick={() =>
                    setPhotoAttachments((prev) => prev.filter((x) => x.key !== att.key))
                  }
                  aria-label="Odebrat fotku"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#b51d37',
                    cursor: 'pointer',
                    padding: 4,
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '10px 14px', whiteSpace: 'normal' }}>
          {error}
        </div>
      )}

      <Button type="submit" disabled={saving} style={{ minHeight: 48, borderRadius: 16 }}>
        {saving ? 'Ukládám návštěvu…' : 'Uložit návštěvu'}
      </Button>
    </form>
  );
};
