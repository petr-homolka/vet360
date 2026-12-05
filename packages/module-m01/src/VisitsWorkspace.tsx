import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { applyCzechTypography, type Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  PageHeader,
  Select,
  SlideoutDrawer,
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
}> = ({ api, patients }) => {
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
  const [therapySummary, setTherapySummary] = useState('');
  const [clientInstructions, setClientInstructions] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');
  const [rxMedicine, setRxMedicine] = useState('');
  const [rxDosage, setRxDosage] = useState('');
  const [rxFreq, setRxFreq] = useState('');
  const [rxDuration, setRxDuration] = useState('');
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

  const patientMap = new Map(patients.map((p) => [p.id, p]));

  const handleAttachTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setClientInstructions((prev) => (prev ? `${prev}\n\n${tpl.body}` : tpl.body));
  };

  const handleCreateVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prescriptions = rxMedicine.trim()
      ? [
          {
            medicineName: rxMedicine.trim(),
            dosage: rxDosage.trim() || 'dle ordinace',
            frequency: rxFreq.trim() || '1x denně',
            duration: rxDuration.trim() || '5 dní',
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
      therapySummary,
      clientInstructions,
      privateNotes,
      prescriptions,
    });
    setSavedNotice(`Návštěva ${res.visit.visitNumber} uložena.`);
    setDiagnosisText('');
    setAnamnesis('');
    setClinicalFindings('');
    setTherapySummary('');
    setClientInstructions('');
    setPrivateNotes('');
    setRxMedicine('');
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
        subtitle="SOAP záznamy, medikace, oddělené soukromé poznámky a zmeškané kontroly."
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
            countText={`Zobrazeno ${filteredVisits.length} návštěv · kliknutím zobrazíte detail`}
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
                    {v.status === 'no_show_wasted_trip'
                      ? 'Marný výjezd'
                      : v.status === 'completed'
                        ? 'Dokončeno'
                        : v.status}
                  </Badge>
                ),
              },
              {
                key: 'date',
                header: 'Datum',
                numeric: true,
                render: (v) => v.visitDate.slice(0, 10),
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
              render: (item) => <Badge tone="warning">Kontrola {item.nextReviewDate}</Badge>,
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
        title="Nová klinická návštěva"
        subtitle="SOAP záznam, medikace i pokyny pro majitele v jednom průvodci."
        width={560}
        onClose={() => setDrawerOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m01-new-visit-form">
              Uzavřít a uložit návštěvu
            </Button>
          </>
        }
      >
        <form
          id="m01-new-visit-form"
          onSubmit={handleCreateVisit}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          <Field label="Pacient">
            <Select value={patientId} onChange={(e) => setPatientId(e.target.value)} required>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.uid})
                </option>
              ))}
            </Select>
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Dlouhodobý případ">
              <Select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
                <option value="">Samostatná návštěva</option>
                {cases
                  .filter((c) => c.patientId === patientId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Stav návštěvy">
              <Select value={status} onChange={(e) => setStatus(e.target.value as VisitStatus)}>
                <option value="completed">Dokončeno</option>
                <option value="planned">Naplánováno</option>
                <option value="no_show_wasted_trip">Marný výjezd</option>
                <option value="cancelled">Zrušeno</option>
              </Select>
            </Field>
          </div>
          <Field label="Diagnóza">
            <Input
              value={diagnosisText}
              onChange={(e) => setDiagnosisText(e.target.value)}
              placeholder="Pracovní nebo finální diagnóza…"
              required
            />
          </Field>
          <Field label="Anamnéza">
            <Textarea rows={2} value={anamnesis} onChange={(e) => setAnamnesis(e.target.value)} />
          </Field>
          <Field label="Klinický nález">
            <Textarea
              rows={2}
              value={clinicalFindings}
              onChange={(e) => setClinicalFindings(e.target.value)}
            />
          </Field>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              borderRadius: 12,
              border: '1px solid var(--vet-border)',
              fontWeight: 500,
              fontSize: 14.5,
            }}
          >
            <input
              type="checkbox"
              checked={isSurgery}
              onChange={(e) => setIsSurgery(e.target.checked)}
            />
            Chirurgický zákrok / narkóza
          </label>
          {isSurgery && (
            <Field label="Záznam o anestezii / operaci">
              <Input value={anesthesiaNote} onChange={(e) => setAnesthesiaNote(e.target.value)} />
            </Field>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Medikace (název léku)">
              <Input
                value={rxMedicine}
                onChange={(e) => setRxMedicine(e.target.value)}
                placeholder="Např. Meloxidyl"
              />
            </Field>
            <Field label="Dávka a frekvence">
              <div style={{ display: 'flex', gap: 8 }}>
                <Input
                  value={rxDosage}
                  onChange={(e) => setRxDosage(e.target.value)}
                  placeholder="2 ml"
                />
                <Input
                  value={rxFreq}
                  onChange={(e) => setRxFreq(e.target.value)}
                  placeholder="1× denně"
                />
              </div>
            </Field>
            <Field label="Doba léčby">
              <Input
                value={rxDuration}
                onChange={(e) => setRxDuration(e.target.value)}
                placeholder="5 dní"
              />
            </Field>
            <Field label="Příští kontrola">
              <Input
                type="date"
                value={rxReviewDate}
                onChange={(e) => setRxReviewDate(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Přiložit šablonu rad">
            <Select value="" onChange={(e) => handleAttachTemplate(e.target.value)}>
              <option value="">Vyberte šablonu jedním klikem…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.practiceId ? 'Moje' : 'Platforma'}] {t.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Pokyny pro klienta (viditelné v portálu)">
            <Textarea
              rows={3}
              value={clientInstructions}
              onChange={(e) => setClientInstructions(e.target.value)}
            />
          </Field>
          <Field label="Soukromé poznámky lékařky (klient je neuvidí)">
            <Textarea
              rows={2}
              value={privateNotes}
              onChange={(e) => setPrivateNotes(e.target.value)}
            />
          </Field>
        </form>
      </SlideoutDrawer>

      <SlideoutDrawer
        open={Boolean(selectedVisit)}
        title={selectedVisit ? `Návštěva ${selectedVisit.visitNumber}` : ''}
        subtitle={
          selectedVisit ? patientMap.get(selectedVisit.patientId)?.name ?? selectedVisit.patientId : ''
        }
        onClose={() => setSelectedVisit(null)}
        footer={
          <Button variant="tertiary" onClick={() => setSelectedVisit(null)}>
            Zavřít
          </Button>
        }
      >
        {selectedVisit && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Card title="Diagnóza & SOAP">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14.5 }}>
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
            {selectedVisit.clientInstructions && (
              <Card tone="mint" title="Pokyny pro majitele">
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 14.5 }}>
                  {applyCzechTypography(selectedVisit.clientInstructions)}
                </div>
              </Card>
            )}
            {selectedVisit.privateNotes && (
              <Card tone="cream" title="Soukromá poznámka lékařky">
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
