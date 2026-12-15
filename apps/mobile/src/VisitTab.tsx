import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  History,
  ImagePlus,
  Lock,
  Plus,
  Receipt,
  Sparkles,
  Syringe,
  Trash2,
  Truck,
  Warehouse,
} from 'lucide-react';
import {
  filterAdviceTemplatesForPatient,
  type CatalogItem,
  type Client,
  type LineItemInput,
  type Location,
  type Patient,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  Textarea,
} from '@vet360/ui';
import { formatCzDate, getBatchStatus, sortBatchesVanFirst, todayIso } from './helpers.js';
import { PatientHistorySheet, type HistorySection } from './PatientHistorySheet.js';
import { compressImageFileToDataUrl } from './photoUtils.js';
import type {
  DraftPhotoAttachment,
  MobileAdviceTemplate,
  MobileBatch,
  MobileCopilotVisitPrefill,
  MobileLedgerEntry,
  MobileOverdueReview,
  MobileVisit,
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
  visits: MobileVisit[];
  ledger: MobileLedgerEntry[];
  overdueReviews: MobileOverdueReview[];
  aiEnabled: boolean;
  prefillPatientId?: string;
  copilotPrefill?: MobileCopilotVisitPrefill | null;
  onConsumeCopilotPrefill?: () => void;
  onOpenAi: (ctxPatient: Patient | null) => void;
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
  visits,
  ledger,
  overdueReviews,
  aiEnabled,
  prefillPatientId,
  copilotPrefill,
  onConsumeCopilotPrefill,
  onOpenAi,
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
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySection, setHistorySection] = useState<HistorySection>('all');
  const [showAllTemplates, setShowAllTemplates] = useState(false);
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
    if (!patientId && patients.length > 0) {
      setPatientId(prefillPatientId ?? patients[0].id);
    }
  }, [patientId, patients, prefillPatientId]);

  useEffect(() => {
    if (prefillPatientId) {
      setPatientId(prefillPatientId);
      setSavedResult(null);
    }
  }, [prefillPatientId]);

  useEffect(() => {
    setShowAllTemplates(false);
  }, [patientId]);

  useEffect(() => {
    if (!copilotPrefill) return;
    if (copilotPrefill.patientId) setPatientId(copilotPrefill.patientId);
    if (copilotPrefill.diagnosisText) setDiagnosisText(copilotPrefill.diagnosisText);
    if (copilotPrefill.anamnesis) setAnamnesis(copilotPrefill.anamnesis);
    if (copilotPrefill.clinicalFindings) setClinicalFindings(copilotPrefill.clinicalFindings);
    if (copilotPrefill.therapySummary) setTherapySummary(copilotPrefill.therapySummary);
    if (copilotPrefill.clientInstructions) setClientInstructions(copilotPrefill.clientInstructions);
    setSavedResult(null);
    onConsumeCopilotPrefill?.();
  }, [copilotPrefill, onConsumeCopilotPrefill]);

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

  const patientVisits = useMemo(
    () =>
      selectedPatient
        ? visits
            .filter((v) => v.patientId === selectedPatient.id)
            .sort((a, b) => b.visitDate.localeCompare(a.visitDate))
        : [],
    [selectedPatient, visits]
  );

  const patientLedger = useMemo(
    () =>
      selectedPatient
        ? ledger
            .filter((l) => l.patientId === selectedPatient.id)
            .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        : [],
    [ledger, selectedPatient]
  );

  const patientOverdue = useMemo(
    () => (selectedPatient ? overdueReviews.filter((o) => o.patientId === selectedPatient.id) : []),
    [overdueReviews, selectedPatient]
  );

  const activeWithdrawals = useMemo(
    () =>
      patientLedger.filter(
        (l) =>
          (l.withdrawalEndMeat && l.withdrawalEndMeat >= today) ||
          (l.withdrawalEndMilk && l.withdrawalEndMilk >= today) ||
          (l.withdrawalEndEggs && l.withdrawalEndEggs >= today)
      ),
    [patientLedger, today]
  );

  const latestVisit = patientVisits[0] ?? null;
  const latestPrivateNote = useMemo(
    () => patientVisits.find((v) => v.privateNotes?.trim())?.privateNotes?.trim() ?? null,
    [patientVisits]
  );
  const priorAnamnesisCount = useMemo(
    () => patientVisits.filter((v) => v.anamnesis.trim().length > 0).length,
    [patientVisits]
  );
  const priorFindingsCount = useMemo(
    () => patientVisits.filter((v) => v.clinicalFindings.trim().length > 0 || Boolean(v.anesthesiaNote)).length,
    [patientVisits]
  );
  const priorTherapyCount = useMemo(
    () =>
      patientVisits.filter((v) => v.therapySummary.trim().length > 0 || v.prescriptions.length > 0).length +
      patientLedger.length,
    [patientLedger.length, patientVisits]
  );

  const speciesFilteredTemplates = useMemo(
    () => filterAdviceTemplatesForPatient(adviceTemplates, selectedPatient),
    [adviceTemplates, selectedPatient]
  );

  const visibleTemplates = showAllTemplates ? adviceTemplates : speciesFilteredTemplates;

  const openHistory = (sec: HistorySection = 'all') => {
    setHistorySection(sec);
    setHistoryOpen(true);
  };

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
          <h1 className="vet-app-large-title">Uloženo</h1>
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
    <form noValidate onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Native Large Title + One-Tap AI Arrival Dictation */}
      <div className="vet-app-screen-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h1 className="vet-app-large-title" style={{ fontSize: 24, lineHeight: 1.2 }}>Nová návštěva</h1>

        <button
          type="button"
          className="vet-mobile-chip"
          style={{
            background: aiEnabled ? '#efeefc' : '#ffffff',
            color: aiEnabled ? '#4539c4' : 'var(--vet-text)',
            fontWeight: 600,
            boxShadow: '0 2px 8px rgba(27, 27, 27, 0.06)',
          }}
          onClick={() => onOpenAi(selectedPatient)}
        >
          <Sparkles size={14} color="#6358de" />
          <span>{aiEnabled ? 'Jsem tady · AI' : 'AI diktát · Pro'}</span>
        </button>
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

      {/* Patient Clinical History Card (always visible context for treating vet) */}
      {selectedPatient && (
        patientVisits.length > 0 || patientLedger.length > 0 ? (
          <div className="vet-app-surface" style={{ gap: 10 }}>
            <button
              type="button"
              onClick={() => openHistory('all')}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                cursor: 'pointer',
                width: '100%',
                textAlign: 'left',
                fontFamily: 'inherit',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                <History size={16} color="#6358de" style={{ flexShrink: 0 }} />
                <strong style={{ fontSize: 15, color: 'var(--vet-text)' }}>Klinická historie</strong>
                <span
                  className="tabular-nums"
                  style={{
                    background: '#efeefc',
                    color: '#4539c4',
                    fontSize: 12,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                  }}
                >
                  {patientVisits.length} {patientVisits.length === 1 ? 'návštěva' : patientVisits.length < 5 ? 'návštěvy' : 'návštěv'}
                </span>
              </div>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 13, fontWeight: 600, color: '#6358de' }}>
                Vše
                <ChevronRight size={15} />
              </span>
            </button>

            {latestVisit && (
              <div
                style={{
                  background: '#f7f8fa',
                  borderRadius: 14,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                  <strong style={{ fontSize: 14, color: 'var(--vet-text)' }}>{latestVisit.diagnosisText}</strong>
                  <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--vet-text-muted)', flexShrink: 0 }}>
                    {formatCzDate(latestVisit.visitDate)}
                  </span>
                </div>
                {latestVisit.anamnesis.trim() && (
                  <div
                    style={{
                      fontSize: 13,
                      color: 'var(--vet-text-muted)',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    <strong>Anamnéza:</strong> {latestVisit.anamnesis}
                  </div>
                )}
                {latestVisit.therapySummary.trim() && (
                  <div
                    style={{
                      fontSize: 13,
                      color: 'var(--vet-text)',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    <strong>Terapie:</strong> {latestVisit.therapySummary}
                  </div>
                )}
              </div>
            )}

            {latestPrivateNote && (
              <div
                style={{
                  background: '#fffbeb',
                  color: '#92400e',
                  borderRadius: 12,
                  padding: '7px 10px',
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Lock size={13} style={{ flexShrink: 0 }} />
                <span>{latestPrivateNote}</span>
              </div>
            )}

            {(activeWithdrawals.length > 0 || patientOverdue.length > 0) && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {activeWithdrawals.map((w) => (
                  <Badge key={w.id} tone="warning">
                    Ochranná lhůta: {w.medicationName}
                  </Badge>
                ))}
                {patientOverdue.map((o) => (
                  <Badge key={`${o.visitId}-${o.medicineName}`} tone="danger">
                    Kontrola: {o.medicineName}
                  </Badge>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="vet-mobile-chip"
                style={{ minHeight: 32, padding: '4px 11px', fontSize: 13, background: '#f4f5f7', boxShadow: 'none' }}
                onClick={() => openHistory('anamnesis')}
              >
                Anamnéza ({priorAnamnesisCount})
              </button>
              <button
                type="button"
                className="vet-mobile-chip"
                style={{ minHeight: 32, padding: '4px 11px', fontSize: 13, background: '#f4f5f7', boxShadow: 'none' }}
                onClick={() => openHistory('therapy')}
              >
                Terapie ({priorTherapyCount})
              </button>
              <button
                type="button"
                className="vet-mobile-chip"
                style={{ minHeight: 32, padding: '4px 11px', fontSize: 13, background: '#f4f5f7', boxShadow: 'none' }}
                onClick={() => openHistory('findings')}
              >
                Nálezy ({priorFindingsCount})
              </button>
            </div>
          </div>
        ) : (
          <div
            className="vet-app-surface"
            style={{
              padding: '10px 14px',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              fontSize: 13.5,
              color: 'var(--vet-text-muted)',
            }}
          >
            <History size={15} style={{ flexShrink: 0 }} />
            <span>První návštěva pacienta – zatím bez předchozí historie.</span>
          </div>
        )
      )}

      {/* SOAP Fields with Dictation & History Links */}
      <div className="vet-mobile-card" style={{ gap: 14 }}>
        <Field label="Diagnóza / důvod výjezdu" required>
          <Input
            value={diagnosisText}
            onChange={(e) => setDiagnosisText(e.target.value)}
            placeholder="Např. Otitis externa dextra, kolika…"
            required
          />
        </Field>

        <Field
          label="Anamnéza"
          action={
            priorAnamnesisCount > 0 ? (
              <button
                type="button"
                className="vet-mobile-chip"
                style={{
                  minHeight: 26,
                  padding: '2px 9px',
                  fontSize: 12,
                  background: '#efeefc',
                  color: '#4539c4',
                  fontWeight: 600,
                  boxShadow: 'none',
                }}
                onClick={() => openHistory('anamnesis')}
              >
                Minulá ({priorAnamnesisCount})
              </button>
            ) : undefined
          }
        >
          <Textarea
            rows={3}
            value={anamnesis}
            onChange={(e) => setAnamnesis(e.target.value)}
            placeholder="Nadiktujte nebo napište průběh potíží…"
          />
        </Field>

        <Field
          label="Klinický nález"
          action={
            priorFindingsCount > 0 ? (
              <button
                type="button"
                className="vet-mobile-chip"
                style={{
                  minHeight: 26,
                  padding: '2px 9px',
                  fontSize: 12,
                  background: '#f4f5f7',
                  color: 'var(--vet-text)',
                  fontWeight: 600,
                  boxShadow: 'none',
                }}
                onClick={() => openHistory('findings')}
              >
                Porovnat minulé ({priorFindingsCount})
              </button>
            ) : undefined
          }
        >
          <Textarea
            rows={3}
            value={clinicalFindings}
            onChange={(e) => setClinicalFindings(e.target.value)}
            placeholder="Teplota, sliznice, poslech, palpace…"
          />
        </Field>

        <Field
          label="Provedená terapie"
          action={
            priorTherapyCount > 0 ? (
              <button
                type="button"
                className="vet-mobile-chip"
                style={{
                  minHeight: 26,
                  padding: '2px 9px',
                  fontSize: 12,
                  background: '#efeefc',
                  color: '#4539c4',
                  fontWeight: 600,
                  boxShadow: 'none',
                }}
                onClick={() => openHistory('therapy')}
              >
                Minulé ({priorTherapyCount})
              </button>
            ) : undefined
          }
        >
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

        {visibleTemplates.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--vet-text-muted)' }}>
                Šablony pokynů{selectedPatient ? ` · ${selectedPatient.speciesName}` : ''}:
              </span>
              {speciesFilteredTemplates.length < adviceTemplates.length && (
                <button
                  type="button"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--vet-iris)',
                    fontFamily: 'inherit',
                    fontSize: 13.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '8px 6px',
                    minHeight: 40,
                  }}
                  onClick={() => setShowAllTemplates((v) => !v)}
                >
                  {showAllTemplates ? 'Jen pro druh' : `Všechny (${adviceTemplates.length})`}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {visibleTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="vet-mobile-chip"
                  style={{
                    background: '#f4f5f7',
                    color: '#1b1b1b',
                    borderRadius: 12,
                    padding: '9px 12px',
                    fontSize: 13.5,
                    lineHeight: '19px',
                    textAlign: 'left',
                    whiteSpace: 'normal',
                    boxShadow: 'none',
                    width: '100%',
                    justifyContent: 'flex-start',
                  }}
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

        {medLines.length > 0 && (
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
                        width: 40,
                        height: 40,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: 10,
                      }}
                    >
                      <Trash2 size={17} />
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
                        step="any"
                        min="0.1"
                        inputMode="decimal"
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Camera size={16} color="var(--vet-iris)" />
            <strong style={{ fontSize: 15 }}>Fotodokumentace ({photoAttachments.length})</strong>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="vet-mobile-chip"
              style={{ background: 'var(--vet-iris-soft)', color: 'var(--vet-iris)', fontWeight: 600, boxShadow: 'none' }}
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera size={15} />
              Vyfotit
            </button>
            <button
              type="button"
              className="vet-mobile-chip"
              style={{ background: '#f4f5f7', boxShadow: 'none' }}
              onClick={() => galleryInputRef.current?.click()}
            >
              <ImagePlus size={15} />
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

        {photoAttachments.length > 0 && (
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

      <PatientHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        patient={selectedPatient}
        visits={patientVisits}
        ledger={patientLedger}
        overdueReviews={patientOverdue}
        initialSection={historySection}
        onAppendAnamnesis={(snippet) =>
          setAnamnesis((prev) => (prev.trim() ? `${prev.trim()}\n${snippet}` : snippet))
        }
        onAppendTherapy={(snippet) =>
          setTherapySummary((prev) => (prev.trim() ? `${prev.trim()}\n${snippet}` : snippet))
        }
      />
    </form>
  );
};
