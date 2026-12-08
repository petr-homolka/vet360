import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_SHORT_LABELS,
  filterAdviceTemplatesForPatient,
  type Patient,
  type PatientCategory,
} from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  Field,
  formatDateCz,
  formatPluralCz,
  formatVisitStatus,
  Input,
  PageHeader,
  Select,
  SlideoutDrawer,
  Switch,
  TableToolbar,
  Textarea,
  UnderlineTabs,
  type AutocompleteOption,
  type createApiClient,
} from '@vet360/ui';
import {
  addDaysIso,
  getDiagnosisSuggestions,
  getQuickMedicinePresets,
  getRecommendedMedicationPlan,
  type DiagnosisPreset,
} from './clinicalPresets.js';
import type {
  AdviceTemplate,
  ClinicalCase,
  ClinicalVisit,
  OverdueReviewItem,
  VisitStatus,
} from './types.js';

export const VisitsWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  patients: Patient[];
  openNewTrigger?: number;
  onCreatePatient?: () => void;
}> = ({ api, patients, openNewTrigger, onCreatePatient }) => {
  const [visits, setVisits] = useState<ClinicalVisit[]>([]);
  const [cases, setCases] = useState<ClinicalCase[]>([]);
  const [templates, setTemplates] = useState<AdviceTemplate[]>([]);
  const [overdue, setOverdue] = useState<OverdueReviewItem[]>([]);

  const [subTab, setSubTab] = useState<'visits' | 'overdue' | 'templates'>('visits');
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedVisit, setSelectedVisit] = useState<ClinicalVisit | null>(null);

  const [patientId, setPatientId] = useState('');
  const [caseId, setCaseId] = useState('');
  const [visitFormError, setVisitFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<VisitStatus>('completed');
  const [isSurgery, setIsSurgery] = useState(false);
  const [anesthesiaNote, setAnesthesiaNote] = useState('');
  const [anamnesis, setAnamnesis] = useState('');
  const [clinicalFindings, setClinicalFindings] = useState('');
  const [diagnosisText, setDiagnosisText] = useState('');
  const [clientInstructions, setClientInstructions] = useState('');
  const [instructionsAutoFilled, setInstructionsAutoFilled] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  const [hasMedication, setHasMedication] = useState(false);
  const [rxMedicine, setRxMedicine] = useState('');
  const [rxSubstances, setRxSubstances] = useState<string[]>([]);
  const [rxDoseQty, setRxDoseQty] = useState('2');
  const [rxDoseUnit, setRxDoseUnit] = useState('ml');
  const [rxFreq, setRxFreq] = useState('1× denně');
  const [rxDurQty, setRxDurQty] = useState('5');
  const [rxDurUnit, setRxDurUnit] = useState('dní');
  const [rxReviewDate, setRxReviewDate] = useState('');
  const [prefilledBySpecies, setPrefilledBySpecies] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [vRes, cRes, tRes, oRes] = await Promise.all([
      api.get<{ visits: ClinicalVisit[] }>('/api/v1/m01/visits'),
      api.get<{ cases: ClinicalCase[] }>('/api/v1/m01/cases'),
      api.get<{ templates: AdviceTemplate[] }>('/api/v1/m01/advice-templates'),
      api.get<{ overdue: OverdueReviewItem[] }>('/api/v1/m01/overdue-reviews'),
    ]);
    setVisits(vRes.visits);
    setCases(cRes.cases);
    setTemplates(tRes.templates);
    setOverdue(oRes.overdue);
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (openNewTrigger && openNewTrigger > 0) {
      setPatientId('');
      setCaseId('');
      setVisitFormError(null);
      setDrawerOpen(true);
    }
  }, [openNewTrigger]);

  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const currentPatient = patientMap.get(patientId);
  const patientCases = cases.filter((c) => c.patientId === patientId);
  const speciesTemplates = useMemo(
    () => filterAdviceTemplatesForPatient(templates, currentPatient),
    [templates, currentPatient]
  );

  useEffect(() => {
    if (caseId && !patientCases.some((c) => c.id === caseId)) {
      setCaseId('');
    }
  }, [caseId, patientCases]);

  const diagnosisSuggestions = useMemo(
    () => getDiagnosisSuggestions(currentPatient, visits),
    [currentPatient, visits]
  );

  const quickMedicineOptions = useMemo(
    () => getQuickMedicinePresets(currentPatient),
    [currentPatient]
  );

  const loadUskvblMedicines = useCallback(
    async (query: string): Promise<AutocompleteOption[]> => {
      try {
        const res = await api.get<{ preparations: any[] }>(
          `/api/v1/uskvbl/search?q=${encodeURIComponent(query)}`
        );
        return (res.preparations ?? []).slice(0, 15).map((prep) => ({
          value: prep.name,
          label: prep.name,
          subtitle: prep.substances?.length ? prep.substances.join(', ') : undefined,
          badge: prep.targetSpecies?.length
            ? prep.targetSpecies.slice(0, 2).join(', ')
            : undefined,
          meta: { substances: prep.substances ?? [] },
        }));
      } catch {
        return [];
      }
    },
    [api]
  );

  const applyTemplateByKeyword = useCallback(
    (keyword?: string, fallbackText?: string) => {
      const canFill = !clientInstructions.trim() || instructionsAutoFilled;
      if (!canFill) return;

      if (keyword) {
        const k = keyword.toLowerCase();
        const tpl = speciesTemplates.find(
          (t) => t.title.toLowerCase().includes(k) || t.body.toLowerCase().includes(k)
        ) ?? templates.find(
          (t) => t.title.toLowerCase().includes(k) || t.body.toLowerCase().includes(k)
        );
        if (tpl) {
          setSelectedTemplateId(tpl.id);
          setClientInstructions(tpl.body);
          setInstructionsAutoFilled(true);
          return;
        }
      }
      if (fallbackText) {
        setClientInstructions(fallbackText);
        setInstructionsAutoFilled(true);
      }
    },
    [clientInstructions, instructionsAutoFilled, templates]
  );

  const applyRecommendedPlan = useCallback(
    (medName: string, substances: string[], pat?: Patient) => {
      const plan = getRecommendedMedicationPlan(medName, substances, pat);
      if (!plan) {
        setPrefilledBySpecies(null);
        return;
      }
      setRxDoseQty(plan.doseQty);
      setRxDoseUnit(plan.doseUnit);
      setRxFreq(plan.freq);
      setRxDurQty(plan.durQty);
      setRxDurUnit(plan.durUnit);
      if (plan.reviewAfterDays) {
        setRxReviewDate(addDaysIso(plan.reviewAfterDays));
      }
      applyTemplateByKeyword(plan.templateKeyword, plan.defaultInstructions);
      setPrefilledBySpecies(pat?.speciesName ?? 'druh pacienta');
    },
    [applyTemplateByKeyword]
  );

  // Recompute species dosage automatically when patient changes while a known medicine is active
  useEffect(() => {
    if (!hasMedication || !rxMedicine.trim()) return;
    applyRecommendedPlan(rxMedicine, rxSubstances, currentPatient);
  }, [patientId]);

  const handleSelectDiagnosis = (opt: AutocompleteOption) => {
    const preset = opt.meta as DiagnosisPreset | undefined;
    if (!preset) return;
    if (preset.reviewAfterDays && !rxReviewDate) {
      setRxReviewDate(addDaysIso(preset.reviewAfterDays));
    }
    applyTemplateByKeyword(preset.templateKeyword, preset.defaultInstructions);
  };

  const handleSelectMedicine = (opt: AutocompleteOption) => {
    const subs = ((opt.meta as { substances?: string[] } | undefined)?.substances) ?? [];
    setRxSubstances(subs);
    applyRecommendedPlan(opt.value, subs, currentPatient);
  };

  const handleAttachTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    if (!tplId) {
      if (instructionsAutoFilled) {
        setClientInstructions('');
        setInstructionsAutoFilled(false);
      }
      return;
    }
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) {
      // Custom user-created template title
      if (!clientInstructions.trim() || instructionsAutoFilled) {
        setClientInstructions(tplId);
        setInstructionsAutoFilled(true);
      }
      return;
    }
    setClientInstructions((prev) =>
      prev && !instructionsAutoFilled ? `${prev}\n\n${tpl.body}` : tpl.body
    );
    setInstructionsAutoFilled(false);
  };

  const handleCreateVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId) {
      setVisitFormError('Nejprve vyberte pacienta.');
      return;
    }
    setVisitFormError(null);
    const prescriptions =
      hasMedication && rxMedicine.trim()
        ? [
            {
              medicineName: rxMedicine.trim(),
              dosage: `${rxDoseQty.trim() || '1'} ${rxDoseUnit}`,
              frequency: rxFreq,
              duration: `${rxDurQty.trim() || '5'} ${rxDurUnit}`,
              nextReviewDate: rxReviewDate || undefined,
            },
          ]
        : [];

    const res = await api.post<{ visit: ClinicalVisit }>('/api/v1/m01/visits', {
      patientId,
      caseId: caseId || undefined,
      visitDate: new Date().toISOString(),
      status,
      isSurgery,
      anesthesiaNote: isSurgery ? anesthesiaNote : undefined,
      anamnesis,
      clinicalFindings,
      diagnosisText,
      therapySummary: '',
      clientInstructions,
      privateNotes,
      prescriptions,
    });
    setSavedNotice(`Návštěva ${res.visit.visitNumber} uložena.`);
    setDiagnosisText('');
    setAnamnesis('');
    setClinicalFindings('');
    setClientInstructions('');
    setInstructionsAutoFilled(false);
    setSelectedTemplateId('');
    setPrivateNotes('');
    setIsSurgery(false);
    setAnesthesiaNote('');
    setHasMedication(false);
    setRxMedicine('');
    setRxSubstances([]);
    setRxDoseQty('2');
    setRxDoseUnit('ml');
    setRxFreq('1× denně');
    setRxDurQty('5');
    setRxDurUnit('dní');
    setRxReviewDate('');
    setPrefilledBySpecies(null);
    setPatientId('');
    setCaseId('');
    setVisitFormError(null);
    setDrawerOpen(false);
    await loadAll();
  };

  const filteredVisits = visits.filter((v) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const pName = patientMap.get(v.patientId)?.name.toLowerCase() ?? '';
    return (
      v.visitNumber.toLowerCase().includes(q) ||
      v.diagnosisText.toLowerCase().includes(q) ||
      pName.includes(q)
    );
  });

  return (
    <div>
      <PageHeader
        title="Klinické návštěvy"
        count={visits.length}
        subtitle="Záznamy vyšetření, medikace, pokyny pro majitele a hlídání kontrol."
        actions={
          <Button
            onClick={() => {
              setPatientId('');
              setCaseId('');
              setVisitFormError(null);
              setDrawerOpen(true);
            }}
          >
            <Plus size={16} /> Nová návštěva
          </Button>
        }
      />

      {savedNotice && (
        <div style={{ marginBottom: 20 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-success)' }}>{savedNotice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setSavedNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}

      <UnderlineTabs
        activeId={subTab}
        onChange={(id) => setSubTab(id as any)}
        tabs={[
          { id: 'visits', label: 'Návštěvy', count: visits.length },
          { id: 'overdue', label: 'Zmeškané kontroly', count: overdue.length },
          { id: 'templates', label: 'Šablony rad', count: templates.length },
        ]}
      />

      {subTab === 'visits' && (
        <>
          <TableToolbar
            countText={`Zobrazeno: ${formatPluralCz(
              filteredVisits.length,
              'návštěva',
              'návštěvy',
              'návštěv'
            )} · kliknutím zobrazíte detail`}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Hledat číslo, pacienta, diagnózu…"
          />
          <DataTable
            rows={filteredVisits}
            rowKey={(v) => v.id}
            onRowClick={(v) => setSelectedVisit(v)}
            columns={[
              {
                key: 'num',
                header: 'Číslo',
                numeric: true,
                render: (v) => <strong>{v.visitNumber}</strong>,
              },
              {
                key: 'patient',
                header: 'Pacient',
                render: (v) => patientMap.get(v.patientId)?.name ?? v.patientId,
              },
              {
                key: 'diag',
                header: 'Diagnóza',
                render: (v) => applyCzechTypography(v.diagnosisText),
              },
              {
                key: 'status',
                header: 'Stav',
                render: (v) => (
                  <Badge
                    tone={
                      v.status === 'completed'
                        ? 'success'
                        : v.status === 'no_show_wasted_trip'
                          ? 'danger'
                          : 'info'
                    }
                  >
                    {formatVisitStatus(v.status)}
                  </Badge>
                ),
              },
              {
                key: 'date',
                header: 'Datum',
                numeric: true,
                render: (v) => formatDateCz(v.visitDate),
              },
            ]}
          />
        </>
      )}

      {subTab === 'overdue' && (
        <DataTable
          rows={overdue}
          rowKey={(item) => `${item.visitId}-${item.medicineName}`}
          emptyText="Žádné zmeškané kontroly po medikaci."
          columns={[
            {
              key: 'pat',
              header: 'Pacient',
              render: (item) => (
                <strong>{patientMap.get(item.patientId)?.name ?? item.patientId}</strong>
              ),
            },
            { key: 'med', header: 'Medikace', render: (item) => item.medicineName },
            { key: 'visit', header: 'Původní návštěva', numeric: true, render: (item) => item.visitNumber },
            {
              key: 'due',
              header: 'Termín kontroly',
              numeric: true,
              render: (item) => <Badge tone="warning">Kontrola {formatDateCz(item.nextReviewDate)}</Badge>,
            },
          ]}
        />
      )}

      {subTab === 'templates' && (
        <DataTable
          rows={templates}
          rowKey={(t) => t.id}
          columns={[
            {
              key: 'src',
              header: 'Původ',
              render: (t) => (
                <Badge tone={t.practiceId ? 'info' : 'neutral'}>
                  {t.practiceId ? 'Vlastní' : 'Platforma'}
                </Badge>
              ),
            },
            { key: 'title', header: 'Název šablony', render: (t) => <strong>{t.title}</strong> },
            {
              key: 'target',
              header: 'Cílový druh',
              render: (t) => {
                if (t.targetSpeciesCodes && t.targetSpeciesCodes.length > 0) {
                  return <Badge tone="success">{t.targetSpeciesCodes.join(', ')}</Badge>;
                }
                if (t.targetCategories && t.targetCategories.length > 0) {
                  return (
                    <Badge tone="info">
                      {t.targetCategories
                        .map((c) => CATEGORY_SHORT_LABELS[c as PatientCategory] ?? c)
                        .join(', ')}
                    </Badge>
                  );
                }
                return <Badge tone="neutral">Všechny druhy</Badge>;
              },
            },
            { key: 'body', header: 'Text rady pro klienta', render: (t) => applyCzechTypography(t.body) },
          ]}
        />
      )}

      <SlideoutDrawer
        open={drawerOpen}
        title="Nová návštěva"
        width={520}
        onClose={() => setDrawerOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m01-new-visit-form">
              Uložit
            </Button>
          </>
        }
      >
        <form
          id="m01-new-visit-form"
          onSubmit={handleCreateVisit}
          style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          {visitFormError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: '#ffecee',
                color: '#b51d37',
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              {visitFormError}
            </div>
          )}

          <Field label="Pacient" required>
            <Select
              searchable
              clearable
              searchPlaceholder="Hledat jméno, UID nebo druh…"
              createActionLabel="Přidat pacienta"
              onCreateAction={onCreatePatient}
              value={patientId}
              onChange={(e) => {
                setPatientId(e.target.value);
                if (visitFormError) setVisitFormError(null);
              }}
            >
              <option value="">Vyberte pacienta…</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.speciesName} ({p.uid})
                </option>
              ))}
            </Select>
          </Field>

          {patientCases.length > 0 ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <Field label="Případ">
                <Select
                  clearable
                  allowCreate
                  listKey="m01-cases"
                  value={caseId}
                  onChange={(e) => setCaseId(e.target.value)}
                >
                  <option value="">Žádný</option>
                  {patientCases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Stav">
                <Select
                  allowCreate
                  listKey="m01-visit-statuses"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as VisitStatus)}
                >
                  <option value="completed">Dokončeno</option>
                  <option value="planned">Naplánováno</option>
                  <option value="no_show_wasted_trip">Marný výjezd</option>
                  <option value="cancelled">Zrušeno</option>
                </Select>
              </Field>
            </div>
          ) : (
            <Field label="Stav">
              <Select
                allowCreate
                listKey="m01-visit-statuses"
                value={status}
                onChange={(e) => setStatus(e.target.value as VisitStatus)}
              >
                <option value="completed">Dokončeno</option>
                <option value="planned">Naplánováno</option>
                <option value="no_show_wasted_trip">Marný výjezd</option>
                <option value="cancelled">Zrušeno</option>
              </Select>
            </Field>
          )}

          <Field label="Diagnóza" required>
            <AutocompleteInput
              listKey="m01-diagnoses"
              value={diagnosisText}
              onChange={setDiagnosisText}
              onSelect={handleSelectDiagnosis}
              onClear={() => {
                if (instructionsAutoFilled) {
                  setClientInstructions('');
                  setInstructionsAutoFilled(false);
                }
                setSelectedTemplateId('');
              }}
              options={diagnosisSuggestions}
              placeholder="Začněte psát nebo vyberte diagnózu…"
              required
            />
          </Field>

          <Field label="Anamnéza">
            <Textarea
              rows={4}
              style={{ minHeight: 112 }}
              fieldHint="Anamnéza"
              value={anamnesis}
              onChange={(e) => setAnamnesis(e.target.value)}
              placeholder="Průběh obtíží…"
            />
          </Field>

          <Field label="Nález">
            <Textarea
              rows={5}
              style={{ minHeight: 140 }}
              fieldHint="Klinický nález"
              value={clinicalFindings}
              onChange={(e) => setClinicalFindings(e.target.value)}
              placeholder="Teplota, vyšetření, ošetření…"
            />
          </Field>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Anestezie</div>
            <Switch
              checked={isSurgery}
              onChange={setIsSurgery}
              label={isSurgery ? 'Zákrok v anestezii' : 'Bez anestezie'}
            />
          </div>

          {isSurgery && (
            <Field label="Záznam anestezie">
              <Textarea
                rows={3}
                style={{ minHeight: 96 }}
                value={anesthesiaNote}
                onChange={(e) => setAnesthesiaNote(e.target.value)}
                placeholder="Preparáty, dávky, průběh…"
              />
            </Field>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Medikace</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <Switch
                checked={hasMedication}
                onChange={setHasMedication}
                label={hasMedication ? 'Předepsat lék' : 'Bez medikace'}
              />
              {hasMedication && prefilledBySpecies && (
                <span className="vet-badge vet-badge-success">
                  <Sparkles size={13} /> Předvyplněno dle druhu: {prefilledBySpecies}
                </span>
              )}
            </div>
          </div>

          {hasMedication && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
                paddingLeft: 14,
                borderLeft: '2px solid var(--vet-iris-border)',
              }}
            >
              <Field label="Lék" required>
                <AutocompleteInput
                  listKey="m01-medicines"
                  value={rxMedicine}
                  onChange={(val) => {
                    setRxMedicine(val);
                    setRxSubstances([]);
                    setPrefilledBySpecies(null);
                  }}
                  onClear={() => {
                    setRxSubstances([]);
                    setPrefilledBySpecies(null);
                  }}
                  onSelect={handleSelectMedicine}
                  options={quickMedicineOptions}
                  loadOptions={loadUskvblMedicines}
                  placeholder="Hledat v ÚSKVBL nebo vybrat častý lék…"
                  required
                />
              </Field>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Field label="Dávka">
                  <div className="vet-input-group">
                    <Input
                      type="number"
                      step="0.25"
                      min="0"
                      value={rxDoseQty}
                      onChange={(e) => setRxDoseQty(e.target.value)}
                      placeholder="2"
                    />
                    <Select
                      allowCreate
                      listKey="m01-dose-units"
                      value={rxDoseUnit}
                      onChange={(e) => setRxDoseUnit(e.target.value)}
                    >
                      <option value="ml">ml</option>
                      <option value="tbl">tbl</option>
                      <option value="kapky">kapky</option>
                      <option value="g">g</option>
                      <option value="mg">mg</option>
                      <option value="pipeta">pipeta</option>
                      <option value="ks">ks</option>
                    </Select>
                  </div>
                </Field>
                <Field label="Frekvence">
                  <Select
                    allowCreate
                    listKey="m01-frequencies"
                    value={rxFreq}
                    onChange={(e) => setRxFreq(e.target.value)}
                  >
                    <option value="1× denně">1× denně</option>
                    <option value="2× denně">2× denně</option>
                    <option value="3× denně">3× denně</option>
                    <option value="obden">Obden</option>
                    <option value="1× týdně">1× týdně</option>
                    <option value="jednorázově">Jednorázově</option>
                  </Select>
                </Field>
                <Field label="Délka">
                  <div className="vet-input-group">
                    <Input
                      type="number"
                      step="1"
                      min="1"
                      value={rxDurQty}
                      onChange={(e) => setRxDurQty(e.target.value)}
                      placeholder="5"
                    />
                    <Select
                      allowCreate
                      listKey="m01-duration-units"
                      value={rxDurUnit}
                      onChange={(e) => setRxDurUnit(e.target.value)}
                    >
                      <option value="dní">dní</option>
                      <option value="týdnů">týdnů</option>
                      <option value="měsíců">měsíců</option>
                    </Select>
                  </div>
                </Field>
                <Field label="Kontrola">
                  <DatePicker
                    value={rxReviewDate}
                    onChange={setRxReviewDate}
                    placeholder="Vyberte datum…"
                  />
                </Field>
              </div>
            </div>
          )}

          <Field label="Šablona">
            <Select
              clearable
              searchable
              allowCreate
              listKey="m01-custom-templates"
              searchPlaceholder="Hledat šablonu…"
              value={selectedTemplateId}
              onChange={(e) => handleAttachTemplate(e.target.value)}
            >
              <option value="">Přiložit šablonu rad…</option>
              {speciesTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.practiceId ? 'Moje' : 'Platforma'}] {t.title}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Pokyny pro klienta">
            <Textarea
              rows={4}
              style={{ minHeight: 130 }}
              fieldHint="Pokyny pro majitele pacienta"
              value={clientInstructions}
              onChange={(e) => {
                setClientInstructions(e.target.value);
                setInstructionsAutoFilled(false);
              }}
              placeholder="Pokyny viditelné v Klientském portálu…"
            />
          </Field>

          <Field label="Interní poznámka">
            <Textarea
              rows={3}
              style={{ minHeight: 100 }}
              fieldHint="Soukromá poznámka lékařky"
              value={privateNotes}
              onChange={(e) => setPrivateNotes(e.target.value)}
              placeholder="Pouze pro praxi…"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      <SlideoutDrawer
        open={Boolean(selectedVisit)}
        title={selectedVisit ? `Návštěva ${selectedVisit.visitNumber}` : ''}
        width={520}
        onClose={() => setSelectedVisit(null)}
        footer={
          <Button variant="tertiary" onClick={() => setSelectedVisit(null)}>
            Zavřít
          </Button>
        }
      >
        {selectedVisit && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>
                {patientMap.get(selectedVisit.patientId)?.name ?? selectedVisit.patientId}
              </strong>
              <span style={{ color: 'var(--vet-text-muted)', fontSize: 13.5 }}>
                {formatDateCz(selectedVisit.visitDate)}
              </span>
            </div>
            <Card title="Vyšetření a diagnóza">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14.5 }}>
                <div>
                  <Badge tone="info">{formatVisitStatus(selectedVisit.status)}</Badge>
                </div>
                <div>
                  <strong>Diagnóza:</strong> {applyCzechTypography(selectedVisit.diagnosisText)}
                </div>
                {selectedVisit.anamnesis && (
                  <div>
                    <strong>Anamnéza:</strong> {applyCzechTypography(selectedVisit.anamnesis)}
                  </div>
                )}
                {selectedVisit.clinicalFindings && (
                  <div>
                    <strong>Nález:</strong> {applyCzechTypography(selectedVisit.clinicalFindings)}
                  </div>
                )}
              </div>
            </Card>
            {selectedVisit.prescriptions && selectedVisit.prescriptions.length > 0 && (
              <Card title="Medikace">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14.5 }}>
                  {selectedVisit.prescriptions.map((rx, i) => (
                    <div key={i} style={{ paddingBottom: 8, borderBottom: '1px solid var(--vet-border-subtle)' }}>
                      <div><strong>{rx.medicineName}</strong></div>
                      <div style={{ color: 'var(--vet-text-muted)', marginTop: 2 }}>
                        {rx.dosage} · {rx.frequency} · {rx.duration}
                        {rx.nextReviewDate ? ` · Kontrola ${formatDateCz(rx.nextReviewDate)}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}
            {selectedVisit.clientInstructions && (
              <Card tone="mint" title="Pokyny pro klienta">
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 14.5 }}>
                  {applyCzechTypography(selectedVisit.clientInstructions)}
                </div>
              </Card>
            )}
            {selectedVisit.privateNotes && (
              <Card tone="cream" title="Interní poznámka">
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 14.5 }}>
                  {applyCzechTypography(selectedVisit.privateNotes)}
                </div>
              </Card>
            )}
          </div>
        )}
      </SlideoutDrawer>
    </div>
  );
};
