import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  ImagePlus,
  Mail,
  MessageCircle,
  Plus,
  Printer,
  Sparkles,
  Syringe,
  Trash2,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_SHORT_LABELS,
  filterAdviceTemplatesForPatient,
  type Client,
  type Patient,
  type PatientCategory,
} from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Badge,
  Button,
  Card,
  compressImageFileToDataUrl,
  DataTable,
  DatePicker,
  Field,
  formatDateCz,
  formatPluralCz,
  formatVisitStatus,
  Input,
  PageHeader,
  PatientPhotoGallery,
  Select,
  SlideoutDrawer,
  Switch,
  TableToolbar,
  Textarea,
  UnderlineTabs,
  type AutocompleteOption,
  type createApiClient,
  type PatientPhotoItem,
} from '@vet360/ui';
import {
  addDaysIso,
  getDiagnosisSuggestions,
  getQuickMedicinePresets,
  getRecommendedMedicationPlan,
  type DiagnosisPreset,
} from './clinicalPresets.js';
import {
  openClinicalReportPrintWindow,
  openFoodAnimalTreatmentPrintWindow,
} from './clinicalPrint.js';
import type {
  AdviceTemplate,
  ClinicalCase,
  ClinicalVisit,
  OverdueReviewItem,
  VisitStatus,
} from './types.js';

interface PatientVaccinationEntry {
  id: string;
  patientId: string;
  vaccineName: string;
  batchNumber?: string;
  appliedAt: string;
  nextDueDate: string;
  reminderSentAt?: string;
  notes?: string;
}

export const VisitsWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  patients: Patient[];
  clients?: Client[];
  practiceName?: string;
  openNewTrigger?: number;
  onCreatePatient?: () => void;
}> = ({ api, patients, clients = [], practiceName, openNewTrigger, onCreatePatient }) => {
  const [visits, setVisits] = useState<ClinicalVisit[]>([]);
  const [cases, setCases] = useState<ClinicalCase[]>([]);
  const [templates, setTemplates] = useState<AdviceTemplate[]>([]);
  const [overdue, setOverdue] = useState<OverdueReviewItem[]>([]);
  const [vaccinations, setVaccinations] = useState<PatientVaccinationEntry[]>([]);

  const [subTab, setSubTab] = useState<'visits' | 'overdue' | 'vaccinations' | 'templates'>('visits');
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
  const [savingVisit, setSavingVisit] = useState(false);

  const [draftPhotos, setDraftPhotos] = useState<Array<{ key: string; caption: string; dataUrl: string }>>([]);
  const draftPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [visitPhotos, setVisitPhotos] = useState<PatientPhotoItem[]>([]);
  const [loadingVisitPhotos, setLoadingVisitPhotos] = useState(false);
  const [showAllPatientPhotos, setShowAllPatientPhotos] = useState(false);

  const [vacDrawerOpen, setVacDrawerOpen] = useState(false);
  const [vacPatientId, setVacPatientId] = useState('');
  const [vacName, setVacName] = useState('');
  const [vacBatch, setVacBatch] = useState('');
  const [vacNextDue, setVacNextDue] = useState(() => addDaysIso(365));
  const [vacNotes, setVacNotes] = useState('');
  const [savingVac, setSavingVac] = useState(false);
  const [vacFormError, setVacFormError] = useState<string | null>(null);
  const [remindingId, setRemindingId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [vRes, cRes, tRes, oRes, vacRes] = await Promise.all([
      api.get<{ visits: ClinicalVisit[] }>('/api/v1/m01/visits'),
      api.get<{ cases: ClinicalCase[] }>('/api/v1/m01/cases'),
      api.get<{ templates: AdviceTemplate[] }>('/api/v1/m01/advice-templates'),
      api.get<{ overdue: OverdueReviewItem[] }>('/api/v1/m01/overdue-reviews'),
      api
        .get<{ vaccinations: PatientVaccinationEntry[] }>('/api/v1/m01/vaccinations')
        .catch(() => ({ vaccinations: [] })),
    ]);
    setVisits(vRes.visits);
    setCases(cRes.cases);
    setTemplates(tRes.templates);
    setOverdue(oRes.overdue);
    setVaccinations(vacRes.vaccinations ?? []);
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (openNewTrigger && openNewTrigger > 0) {
      setPatientId('');
      setCaseId('');
      setVisitFormError(null);
      setDraftPhotos([]);
      setDrawerOpen(true);
    }
  }, [openNewTrigger]);

  useEffect(() => {
    if (!selectedVisit) {
      setVisitPhotos([]);
      setShowAllPatientPhotos(false);
      return;
    }
    let cancelled = false;
    setLoadingVisitPhotos(true);
    api
      .get<{ photos: PatientPhotoItem[] }>(
        `/api/v1/m01/patients/${encodeURIComponent(selectedVisit.patientId)}/photos`
      )
      .then((res) => {
        if (!cancelled) setVisitPhotos(res.photos ?? []);
      })
      .catch(() => {
        if (!cancelled) setVisitPhotos([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingVisitPhotos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, selectedVisit]);

  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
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
    if (savingVisit) return;
    if (!patientId) {
      setVisitFormError('Nejprve vyberte pacienta.');
      return;
    }
    setVisitFormError(null);
    setSavingVisit(true);
    try {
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

      let failedPhotos = 0;
      for (const dp of draftPhotos) {
        try {
          await api.post(`/api/v1/m01/patients/${encodeURIComponent(patientId)}/photos`, {
            caption: dp.caption.trim() || 'Snímek k návštěvě',
            dataUrl: dp.dataUrl,
            visitId: res.visit.id,
          });
        } catch {
          failedPhotos++;
        }
      }

      setSavedNotice(
        failedPhotos > 0
          ? `Návštěva ${res.visit.visitNumber} uložena, ale ${failedPhotos} fotografií se nepodařilo nahrát — můžete je přiložit v detailu návštěvy.`
          : `Návštěva ${res.visit.visitNumber} uložena.`
      );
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
      setDraftPhotos([]);
      setPatientId('');
      setCaseId('');
      setVisitFormError(null);
      setDrawerOpen(false);
      await loadAll();
      if (failedPhotos > 0) {
        setSelectedVisit(res.visit);
      }
    } catch (err: any) {
      setVisitFormError(err?.message ?? 'Návštěvu se nepodařilo uložit.');
    } finally {
      setSavingVisit(false);
    }
  };

  const handleDraftFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setVisitFormError(null);
    try {
      const next: Array<{ key: string; caption: string; dataUrl: string }> = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(f.type)) continue;
        const dataUrl = await compressImageFileToDataUrl(f);
        if (dataUrl.length > 4_500_000) {
          throw new Error(`Soubor ${f.name} je i po kompresi příliš velký (limit 4,5 MB).`);
        }
        next.push({
          key: `dp_${Date.now()}_${i}`,
          caption: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Klinický snímek',
          dataUrl,
        });
      }
      if (next.length === 0) {
        setVisitFormError('Vyberte platný obrázek (JPG, PNG, WebP nebo GIF).');
      } else {
        setDraftPhotos((prev) => [...prev, ...next]);
      }
    } catch (err: any) {
      setVisitFormError(err?.message ?? 'Zpracování snímku se nezdařilo.');
    } finally {
      if (draftPhotoInputRef.current) draftPhotoInputRef.current.value = '';
    }
  };

  const handleUploadSelectedVisitPhotos = async (
    items: Array<{ caption: string; dataUrl: string; visitId?: string }>
  ) => {
    if (!selectedVisit) return;
    for (const item of items) {
      const res = await api.post<{ photo: PatientPhotoItem }>(
        `/api/v1/m01/patients/${encodeURIComponent(selectedVisit.patientId)}/photos`,
        {
          caption: item.caption,
          dataUrl: item.dataUrl,
          visitId: item.visitId ?? selectedVisit.id,
        }
      );
      setVisitPhotos((prev) => [res.photo, ...prev]);
    }
  };

  const handleDeleteSelectedVisitPhoto = async (photoId: string) => {
    await api.del(`/api/v1/m01/photos/${encodeURIComponent(photoId)}`);
    setVisitPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const handleRecordVaccination = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vacPatientId || !vacName.trim() || !vacNextDue || savingVac) return;
    setSavingVac(true);
    setVacFormError(null);
    try {
      await api.post('/api/v1/m01/vaccinations', {
        patientId: vacPatientId,
        vaccineName: vacName.trim(),
        batchNumber: vacBatch.trim() || undefined,
        nextDueDate: vacNextDue,
        notes: vacNotes.trim() || undefined,
      });
      setVacName('');
      setVacBatch('');
      setVacNotes('');
      setVacDrawerOpen(false);
      setSavedNotice('Záznam o vakcinaci uložen do knihy očkování.');
      await loadAll();
    } catch (err: any) {
      setVacFormError(err?.message ?? 'Záznam o vakcinaci se nepodařilo uložit.');
    } finally {
      setSavingVac(false);
    }
  };

  const markVaccinationReminded = async (vac: PatientVaccinationEntry, channelLabel: string) => {
    if (remindingId === vac.id) return;
    setRemindingId(vac.id);
    try {
      const res = await api.patch<{ reminderSentAt: string }>(
        `/api/v1/m01/vaccinations/${encodeURIComponent(vac.id)}/remind`,
        {}
      );
      setVaccinations((prev) =>
        prev.map((item) =>
          item.id === vac.id ? { ...item, reminderSentAt: res.reminderSentAt } : item
        )
      );
      setSavedNotice(`Připomínka revakcinace (${channelLabel}) označena jako odeslaná.`);
    } catch (err: any) {
      setSavedNotice(err?.message ?? 'Nepodařilo se zaznamenat odeslání připomínky.');
    } finally {
      setRemindingId(null);
    }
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
              setDraftPhotos([]);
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
          { id: 'vaccinations', label: 'Vakcinace a připomínky', count: vaccinations.length },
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

      {subTab === 'vaccinations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
              Hlídání revakcinací a rychlé pozvánky majitelům přes WhatsApp, e-mail nebo SMS.
            </span>
            <Button
              size="sm"
              onClick={() => {
                setVacPatientId(patients[0]?.id ?? '');
                setVacName('');
                setVacBatch('');
                setVacNextDue(addDaysIso(365));
                setVacNotes('');
                setVacFormError(null);
                setVacDrawerOpen(true);
              }}
            >
              <Syringe size={15} /> Zapsat vakcinaci
            </Button>
          </div>
          <DataTable
            rows={vaccinations}
            rowKey={(v) => v.id}
            emptyText="Zatím nejsou evidované žádné vakcinace."
            columns={[
              {
                key: 'pat',
                header: 'Pacient a majitel',
                render: (v) => {
                  const pat = patientMap.get(v.patientId);
                  const owner = pat ? clientMap.get(pat.clientId) : undefined;
                  return (
                    <div>
                      <strong>{pat?.name ?? v.patientId}</strong>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        {pat?.speciesName ?? ''}
                        {owner ? ` · ${owner.displayName}` : ''}
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'vaccine',
                header: 'Vakcína a šarže',
                render: (v) => (
                  <div>
                    <strong>{v.vaccineName}</strong>
                    <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                      Podáno {formatDateCz(v.appliedAt)}
                      {v.batchNumber ? ` · šarže ${v.batchNumber}` : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'due',
                header: 'Termín revakcinace',
                numeric: true,
                render: (v) => {
                  const todayIso = new Date().toISOString().slice(0, 10);
                  const soonIso = addDaysIso(14);
                  const isOverdue = v.nextDueDate < todayIso;
                  const isSoon = !isOverdue && v.nextDueDate <= soonIso;
                  return (
                    <Badge tone={isOverdue ? 'danger' : isSoon ? 'warning' : 'success'}>
                      {isOverdue ? 'Po termínu ' : isSoon ? 'Brzy ' : ''}
                      {formatDateCz(v.nextDueDate)}
                    </Badge>
                  );
                },
              },
              {
                key: 'remind',
                header: 'Připomínka majiteli',
                render: (v) => {
                  const pat = patientMap.get(v.patientId);
                  const owner = pat ? clientMap.get(pat.clientId) : undefined;
                  const msgText = `Dobrý den, připomínáme termín přeočkování (${v.vaccineName}) pro pacienta ${pat?.name ?? 'vaše zvíře'} dne ${formatDateCz(v.nextDueDate)}. Budeme se těšit na potvrzení termínu.`;
                  const rawDigits = (owner?.phone ?? '').replace(/[^\d]/g, '');
                  const phoneDigits = rawDigits.startsWith('00420') ? rawDigits.slice(2) : rawDigits;
                  const waPhone = phoneDigits.length === 9 ? `420${phoneDigits}` : phoneDigits;
                  return (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}?text=${encodeURIComponent(msgText)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="vet-btn vet-btn-secondary vet-btn-sm"
                          style={{ textDecoration: 'none' }}
                          onClick={() => void markVaccinationReminded(v, 'WhatsApp')}
                        >
                          <MessageCircle size={13} /> WhatsApp
                        </a>
                      )}
                      {owner?.email && (
                        <a
                          href={`mailto:${encodeURIComponent(owner.email)}?subject=${encodeURIComponent(`Připomínka revakcinace – ${pat?.name ?? 'Vet360'}`)}&body=${encodeURIComponent(msgText)}`}
                          className="vet-btn vet-btn-secondary vet-btn-sm"
                          style={{ textDecoration: 'none' }}
                          onClick={() => void markVaccinationReminded(v, 'E-mail')}
                        >
                          <Mail size={13} /> E-mail
                        </a>
                      )}
                      <Button
                        type="button"
                        variant="tertiary"
                        size="sm"
                        disabled={remindingId === v.id}
                        onClick={() => {
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            void navigator.clipboard.writeText(msgText);
                          }
                          void markVaccinationReminded(v, 'SMS text');
                        }}
                      >
                        <Copy size={13} /> SMS
                      </Button>
                      {v.reminderSentAt && (
                        <Badge tone="info">Odesláno {formatDateCz(v.reminderSentAt)}</Badge>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />
        </div>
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
            <Button type="button" variant="tertiary" onClick={() => setDrawerOpen(false)} disabled={savingVisit}>
              Zrušit
            </Button>
            <Button type="submit" form="m01-new-visit-form" disabled={savingVisit}>
              {savingVisit ? 'Ukládám…' : 'Uložit'}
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

          <Field label="Fotodokumentace k návštěvě">
            <input
              ref={draftPhotoInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleDraftFilesSelected(e.target.files)}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => draftPhotoInputRef.current?.click()}
                >
                  <ImagePlus size={15} /> Přiložit snímky ({draftPhotos.length})
                </Button>
              </div>
              {draftPhotos.map((dp, idx) => (
                <div
                  key={dp.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: 8,
                    border: '1px solid var(--vet-border)',
                    borderRadius: 12,
                    background: '#ffffff',
                  }}
                >
                  <img
                    src={dp.dataUrl}
                    alt={dp.caption}
                    style={{ width: 52, height: 52, borderRadius: 8, objectFit: 'cover' }}
                  />
                  <Input
                    value={dp.caption}
                    onChange={(e) =>
                      setDraftPhotos((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, caption: e.target.value } : item))
                      )
                    }
                    placeholder="Popisek snímku…"
                  />
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    onClick={() => setDraftPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Odebrat snímek"
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
          </Field>
        </form>
      </SlideoutDrawer>

      <SlideoutDrawer
        open={Boolean(selectedVisit)}
        title={selectedVisit ? `Návštěva ${selectedVisit.visitNumber}` : ''}
        width={520}
        onClose={() => setSelectedVisit(null)}
        footer={
          selectedVisit ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const pat = patientMap.get(selectedVisit.patientId);
                    const owner = pat ? clientMap.get(pat.clientId) : undefined;
                    const ok = openClinicalReportPrintWindow({
                      practiceName,
                      patient: pat,
                      owner,
                      visit: selectedVisit,
                    });
                    if (!ok) {
                      setSavedNotice('Povolte vyskakovací okna prohlížeče pro tisk A4 zprávy.');
                    }
                  }}
                >
                  <Printer size={14} /> A4 lékařská zpráva
                </Button>
                {patientMap.get(selectedVisit.patientId)?.isFoodProducing && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const pat = patientMap.get(selectedVisit.patientId);
                      const owner = pat ? clientMap.get(pat.clientId) : undefined;
                      const ok = openFoodAnimalTreatmentPrintWindow({
                        practiceName,
                        patient: pat,
                        owner,
                        visit: selectedVisit,
                      });
                      if (!ok) {
                        setSavedNotice('Povolte vyskakovací okna prohlížeče pro tisk záznamu SVS.');
                      }
                    }}
                  >
                    <Printer size={14} /> Záznam SVS ČR
                  </Button>
                )}
              </div>
              <Button variant="tertiary" onClick={() => setSelectedVisit(null)}>
                Zavřít
              </Button>
            </div>
          ) : null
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
            <Card
              title={`Fotodokumentace (${
                showAllPatientPhotos
                  ? visitPhotos.length
                  : visitPhotos.filter((p) => p.visitId === selectedVisit.id).length
              })`}
              action={
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  onClick={() => setShowAllPatientPhotos((v) => !v)}
                >
                  {showAllPatientPhotos
                    ? 'Pouze tato návštěva'
                    : `Vše u pacienta (${visitPhotos.length})`}
                </Button>
              }
            >
              <PatientPhotoGallery
                photos={
                  showAllPatientPhotos
                    ? visitPhotos
                    : visitPhotos.filter((p) => p.visitId === selectedVisit.id)
                }
                fixedVisitId={selectedVisit.id}
                loading={loadingVisitPhotos}
                emptyText="K této návštěvě zatím nejsou přiloženy žádné fotografie."
                onUpload={handleUploadSelectedVisitPhotos}
                onDelete={handleDeleteSelectedVisitPhoto}
              />
            </Card>
          </div>
        )}
      </SlideoutDrawer>

      <SlideoutDrawer
        open={vacDrawerOpen}
        title="Zapsat vakcinaci"
        width={480}
        onClose={() => setVacDrawerOpen(false)}
        footer={
          <>
            <Button
              type="button"
              variant="tertiary"
              onClick={() => setVacDrawerOpen(false)}
              disabled={savingVac}
            >
              Zrušit
            </Button>
            <Button type="submit" form="m01-new-vac-form" disabled={savingVac}>
              {savingVac ? 'Ukládám…' : 'Uložit vakcinaci'}
            </Button>
          </>
        }
      >
        <form
          id="m01-new-vac-form"
          onSubmit={handleRecordVaccination}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          {vacFormError && (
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
              {vacFormError}
            </div>
          )}
          <Field label="Pacient" required>
            <Select
              searchable
              clearable
              value={vacPatientId}
              onChange={(e) => setVacPatientId(e.target.value)}
              required
            >
              <option value="">Vyberte pacienta…</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.speciesName})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Název vakcíny" required>
            <Input
              value={vacName}
              onChange={(e) => setVacName(e.target.value)}
              placeholder="Např. Nobivac DHPPi + RL, Purevax RCP…"
              required
            />
          </Field>
          <Field label="Číslo šarže">
            <Input
              value={vacBatch}
              onChange={(e) => setVacBatch(e.target.value)}
              placeholder="Např. A219B01"
            />
          </Field>
          <Field label="Příští termín revakcinace" required>
            <DatePicker value={vacNextDue} onChange={setVacNextDue} required />
          </Field>
          <Field label="Poznámka">
            <Textarea
              rows={2}
              style={{ minHeight: 80 }}
              fieldHint="Poznámka k očkování"
              value={vacNotes}
              onChange={(e) => setVacNotes(e.target.value)}
              placeholder="Reakce, doporučení…"
            />
          </Field>
        </form>
      </SlideoutDrawer>
    </div>
  );
};
