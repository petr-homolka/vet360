import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { applyCzechTypography, type Patient } from '@vet360/shared-domain';
import {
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
  type createApiClient,
} from '@vet360/ui';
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
}> = ({ api, patients, openNewTrigger }) => {
  const [visits, setVisits] = useState<ClinicalVisit[]>([]);
  const [cases, setCases] = useState<ClinicalCase[]>([]);
  const [templates, setTemplates] = useState<AdviceTemplate[]>([]);
  const [overdue, setOverdue] = useState<OverdueReviewItem[]>([]);

  const [subTab, setSubTab] = useState<'visits' | 'overdue' | 'templates'>('visits');
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedVisit, setSelectedVisit] = useState<ClinicalVisit | null>(null);

  const [patientId, setPatientId] = useState(patients[0]?.id ?? '');
  const [caseId, setCaseId] = useState('');
  const [status, setStatus] = useState<VisitStatus>('completed');
  const [isSurgery, setIsSurgery] = useState(false);
  const [anesthesiaNote, setAnesthesiaNote] = useState('');
  const [anamnesis, setAnamnesis] = useState('');
  const [clinicalFindings, setClinicalFindings] = useState('');
  const [diagnosisText, setDiagnosisText] = useState('');
  const [clientInstructions, setClientInstructions] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  const [hasMedication, setHasMedication] = useState(false);
  const [rxMedicine, setRxMedicine] = useState('');
  const [rxDoseQty, setRxDoseQty] = useState('2');
  const [rxDoseUnit, setRxDoseUnit] = useState('ml');
  const [rxFreq, setRxFreq] = useState('1× denně');
  const [rxDurQty, setRxDurQty] = useState('5');
  const [rxDurUnit, setRxDurUnit] = useState('dní');
  const [rxReviewDate, setRxReviewDate] = useState('');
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
    if (!patientId && patients[0]) setPatientId(patients[0].id);
  }, [patientId, patients]);

  useEffect(() => {
    if (openNewTrigger && openNewTrigger > 0) {
      setDrawerOpen(true);
    }
  }, [openNewTrigger]);

  const patientMap = new Map(patients.map((p) => [p.id, p]));
  const patientCases = cases.filter((c) => c.patientId === patientId);

  useEffect(() => {
    if (caseId && !patientCases.some((c) => c.id === caseId)) {
      setCaseId('');
    }
  }, [caseId, patientCases]);

  const handleAttachTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setClientInstructions((prev) => (prev ? `${prev}\n\n${tpl.body}` : tpl.body));
  };

  const handleCreateVisit = async (e: React.FormEvent) => {
    e.preventDefault();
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
    setPrivateNotes('');
    setIsSurgery(false);
    setAnesthesiaNote('');
    setHasMedication(false);
    setRxMedicine('');
    setRxDoseQty('2');
    setRxDoseUnit('ml');
    setRxFreq('1× denně');
    setRxDurQty('5');
    setRxDurUnit('dní');
    setRxReviewDate('');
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
          <Button onClick={() => setDrawerOpen(true)}>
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
          <Field label="Pacient" required>
            <Select
              searchable
              searchPlaceholder="Hledat jméno, UID nebo druh…"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.speciesName} ({p.uid})
                </option>
              ))}
            </Select>
          </Field>

          {patientCases.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <Field label="Případ">
                <Select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
                  <option value="">Žádný</option>
                  {patientCases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Stav">
                <Select value={status} onChange={(e) => setStatus(e.target.value as VisitStatus)}>
                  <option value="completed">Dokončeno</option>
                  <option value="planned">Naplánováno</option>
                  <option value="no_show_wasted_trip">Marný výjezd</option>
                  <option value="cancelled">Zrušeno</option>
                </Select>
              </Field>
            </div>
          )}

          {patientCases.length === 0 && (
            <Field label="Stav">
              <Select value={status} onChange={(e) => setStatus(e.target.value as VisitStatus)}>
                <option value="completed">Dokončeno</option>
                <option value="planned">Naplánováno</option>
                <option value="no_show_wasted_trip">Marný výjezd</option>
                <option value="cancelled">Zrušeno</option>
              </Select>
            </Field>
          )}

          <Field label="Diagnóza" required>
            <Input
              value={diagnosisText}
              onChange={(e) => setDiagnosisText(e.target.value)}
              placeholder="Např. Akutní gastritida"
              required
            />
          </Field>

          <Field label="Anamnéza">
            <Textarea
              rows={4}
              style={{ minHeight: 112 }}
              value={anamnesis}
              onChange={(e) => setAnamnesis(e.target.value)}
              placeholder="Průběh obtíží…"
            />
          </Field>

          <Field label="Nález">
            <Textarea
              rows={5}
              style={{ minHeight: 140 }}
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
            <Switch
              checked={hasMedication}
              onChange={setHasMedication}
              label={hasMedication ? 'Předepsat lék' : 'Bez medikace'}
            />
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
                <Input
                  value={rxMedicine}
                  onChange={(e) => setRxMedicine(e.target.value)}
                  placeholder="Název přípravku…"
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
                    <Select value={rxDoseUnit} onChange={(e) => setRxDoseUnit(e.target.value)}>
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
                  <Select value={rxFreq} onChange={(e) => setRxFreq(e.target.value)}>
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
                    <Select value={rxDurUnit} onChange={(e) => setRxDurUnit(e.target.value)}>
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
              searchable
              searchPlaceholder="Hledat šablonu…"
              value=""
              onChange={(e) => handleAttachTemplate(e.target.value)}
            >
              <option value="">Přiložit šablonu rad…</option>
              {templates.map((t) => (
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
              value={clientInstructions}
              onChange={(e) => setClientInstructions(e.target.value)}
              placeholder="Pokyny viditelné v Klientském portálu…"
            />
          </Field>

          <Field label="Interní poznámka">
            <Textarea
              rows={3}
              style={{ minHeight: 100 }}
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
