import React, { useCallback, useEffect, useState } from 'react';
import { applyCzechTypography, type Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  Select,
  Textarea,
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
    await loadAll();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {overdue.length > 0 && (
        <Card title="Fronta zmeškaných kontrol po medikaci">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {overdue.map((item) => (
              <div
                key={`${item.visitId}-${item.medicineName}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'var(--vet-warning-soft)',
                }}
              >
                <div>
                  <strong>{patientMap.get(item.patientId)?.name ?? item.patientId}</strong> ·{' '}
                  {item.medicineName} ({item.visitNumber})
                </div>
                <Badge tone="warning">Kontrola byla {item.nextReviewDate}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {savedNotice && (
        <div className="vet-badge vet-badge-success" style={{ borderRadius: 10, padding: 10 }}>
          {savedNotice}
        </div>
      )}

      <Card title="Nový klinický záznam návštěvy (SOAP & plynulé uzavření)">
        <form onSubmit={handleCreateVisit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <Field label="Pacient">
              <Select value={patientId} onChange={(e) => setPatientId(e.target.value)} required>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.uid})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Dlouhodobý případ (volitelné)">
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
                <option value="no_show_wasted_trip">Marný výjezd (klient nebyl na místě)</option>
                <option value="cancelled">Zrušeno</option>
              </Select>
            </Field>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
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
          </div>

          <Field label="Diagnóza">
            <Input
              value={diagnosisText}
              onChange={(e) => setDiagnosisText(e.target.value)}
              placeholder="Pracovní nebo finální diagnóza…"
              required
            />
          </Field>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr', gap: 8 }}>
            <Field label="Medikace (název léku)">
              <Input value={rxMedicine} onChange={(e) => setRxMedicine(e.target.value)} placeholder="Např. Meloxidyl" />
            </Field>
            <Field label="Dávka">
              <Input value={rxDosage} onChange={(e) => setRxDosage(e.target.value)} placeholder="2 ml" />
            </Field>
            <Field label="Frekvence">
              <Input value={rxFreq} onChange={(e) => setRxFreq(e.target.value)} placeholder="1× denně" />
            </Field>
            <Field label="Doba">
              <Input value={rxDuration} onChange={(e) => setRxDuration(e.target.value)} placeholder="5 dní" />
            </Field>
            <Field label="Příští kontrola">
              <Input type="date" value={rxReviewDate} onChange={(e) => setRxReviewDate(e.target.value)} />
            </Field>
          </div>

          <Field label="Přiložit šablonu rad pro majitele (platformní i vlastní)">
            <Select value="" onChange={(e) => handleAttachTemplate(e.target.value)}>
              <option value="">Vyberte šablonu rady jedním klikem…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.practiceId ? 'Moje' : 'Platforma'}] {t.title}
                </option>
              ))}
            </Select>
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Pokyny pro klienta (zobrazí se v Klientském portálu)">
              <Textarea
                rows={3}
                value={clientInstructions}
                onChange={(e) => setClientInstructions(e.target.value)}
              />
            </Field>
            <Field label="Soukromé poznámky lékařky (klient je nikdy neuvidí)">
              <Textarea
                rows={3}
                value={privateNotes}
                onChange={(e) => setPrivateNotes(e.target.value)}
              />
            </Field>
          </div>

          <div>
            <Button type="submit">Uzavřít a uložit návštěvu</Button>
          </div>
        </form>
      </Card>

      <Card title="Historie klinických návštěv">
        <DataTable
          rows={visits}
          rowKey={(v) => v.id}
          columns={[
            { key: 'num', header: 'Číslo', numeric: true, render: (v) => <strong>{v.visitNumber}</strong> },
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
                  {v.status === 'no_show_wasted_trip' ? 'Marný výjezd' : v.status}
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
      </Card>
    </div>
  );
};
