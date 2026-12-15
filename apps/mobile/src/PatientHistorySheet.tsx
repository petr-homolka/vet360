import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ClipboardList,
  Lock,
  Plus,
  Stethoscope,
  Syringe,
} from 'lucide-react';
import type { Patient } from '@vet360/shared-domain';
import { Badge, SlideoutDrawer } from '@vet360/ui';
import { formatCzDate, todayIso } from './helpers.js';
import type { MobileLedgerEntry, MobileOverdueReview, MobileVisit } from './types.js';

export type HistorySection = 'all' | 'anamnesis' | 'therapy' | 'findings';

function formatNotePlainText(raw?: string): string {
  if (!raw) return '';
  if (!raw.includes('<') && !raw.includes('&')) return raw.trim();
  return raw
    .replace(/<div[^>]*vet-rt-todo[^>]*>\s*<input[^>]*checked[^>]*>\s*/gi, '☑ ')
    .replace(/<div[^>]*vet-rt-todo[^>]*>\s*<input[^>]*>\s*/gi, '☐ ')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const PatientHistorySheet: React.FC<{
  open: boolean;
  onClose: () => void;
  patient: Patient | null;
  visits: MobileVisit[];
  ledger: MobileLedgerEntry[];
  overdueReviews?: MobileOverdueReview[];
  initialSection?: HistorySection;
  onAppendAnamnesis?: (text: string) => void;
  onAppendTherapy?: (text: string) => void;
}> = ({
  open,
  onClose,
  patient,
  visits,
  ledger,
  overdueReviews = [],
  initialSection = 'all',
  onAppendAnamnesis,
  onAppendTherapy,
}) => {
  const [section, setSection] = useState<HistorySection>(initialSection);
  const [insertedNotice, setInsertedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
      setInsertedNotice(null);
    }
  }, [initialSection, open]);

  useEffect(() => {
    if (!insertedNotice) return;
    const t = window.setTimeout(() => setInsertedNotice(null), 2400);
    return () => window.clearTimeout(t);
  }, [insertedNotice]);

  const sortedVisits = useMemo(
    () => [...visits].sort((a, b) => b.visitDate.localeCompare(a.visitDate)),
    [visits]
  );

  const sortedLedger = useMemo(
    () => [...ledger].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    [ledger]
  );

  const today = todayIso();

  const anamnesisVisits = useMemo(
    () => sortedVisits.filter((v) => v.anamnesis.trim().length > 0),
    [sortedVisits]
  );

  const findingsVisits = useMemo(
    () => sortedVisits.filter((v) => v.clinicalFindings.trim().length > 0 || Boolean(v.anesthesiaNote)),
    [sortedVisits]
  );

  const therapyVisits = useMemo(
    () =>
      sortedVisits.filter(
        (v) =>
          v.therapySummary.trim().length > 0 ||
          v.prescriptions.length > 0 ||
          sortedLedger.some((l) => l.visitId === v.id)
      ),
    [sortedLedger, sortedVisits]
  );

  const activeWithdrawals = useMemo(
    () =>
      sortedLedger.filter(
        (l) =>
          (l.withdrawalEndMeat && l.withdrawalEndMeat >= today) ||
          (l.withdrawalEndMilk && l.withdrawalEndMilk >= today) ||
          (l.withdrawalEndEggs && l.withdrawalEndEggs >= today)
      ),
    [sortedLedger, today]
  );

  const ledgerByVisitId = useMemo(() => {
    const map = new Map<string, MobileLedgerEntry[]>();
    for (const item of sortedLedger) {
      if (!item.visitId) continue;
      const list = map.get(item.visitId) ?? [];
      list.push(item);
      map.set(item.visitId, list);
    }
    return map;
  }, [sortedLedger]);

  const standaloneLedger = useMemo(
    () => sortedLedger.filter((l) => !l.visitId || !sortedVisits.some((v) => v.id === l.visitId)),
    [sortedLedger, sortedVisits]
  );

  const overdueKeys = useMemo(
    () => new Set(overdueReviews.map((o) => `${o.visitId}::${o.medicineName}`)),
    [overdueReviews]
  );

  const handleReferenceAnamnesis = (visit: MobileVisit) => {
    if (!onAppendAnamnesis) return;
    const snippet = `[${formatCzDate(visit.visitDate)} · ${visit.diagnosisText}] ${visit.anamnesis.trim()}`;
    onAppendAnamnesis(snippet);
    setInsertedNotice('Navázáno do pole Anamnéza');
  };

  const handleReferenceTherapy = (text: string, dateIso: string) => {
    if (!onAppendTherapy) return;
    const snippet = `[${formatCzDate(dateIso)}] ${text.trim()}`;
    onAppendTherapy(snippet);
    setInsertedNotice('Navázáno do pole Provedená terapie');
  };

  const hasPermanentContext = Boolean(
    patient &&
      (patient.clinicalAlerts.length > 0 ||
        patient.husbandryNotes?.trim() ||
        patient.wildlifeOriginNote?.trim())
  );

  return (
    <SlideoutDrawer
      open={open && Boolean(patient)}
      onClose={onClose}
      title={patient ? `Historie · ${patient.name}` : 'Historie pacienta'}
      subtitle={
        patient
          ? `${patient.speciesName}${patient.breed ? ` · ${patient.breed}` : ''} · ${sortedVisits.length} ${
              sortedVisits.length === 1
                ? 'návštěva'
                : sortedVisits.length >= 2 && sortedVisits.length <= 4
                  ? 'návštěvy'
                  : 'návštěv'
            }`
          : undefined
      }
      width={430}
    >
      {patient && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="vet-app-segmented" role="tablist" aria-label="Sekce historie">
            {(
              [
                { id: 'all', label: 'Vše' },
                { id: 'anamnesis', label: 'Anamnéza' },
                { id: 'therapy', label: 'Terapie' },
                { id: 'findings', label: 'Nálezy' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={section === tab.id}
                className={`vet-app-segmented-btn ${section === tab.id ? 'vet-app-segmented-btn-active' : ''}`}
                onClick={() => setSection(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {insertedNotice && (
            <div
              style={{
                background: '#ecfdf3',
                color: '#065f46',
                borderRadius: 14,
                padding: '9px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13.5,
                fontWeight: 600,
              }}
            >
              <Check size={15} />
              <span>{insertedNotice}</span>
            </div>
          )}

          {/* ALL VIEW */}
          {section === 'all' && (
            <>
              {hasPermanentContext && (
                <div className="vet-app-surface" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 14.5 }}>Trvalý klinický kontext</strong>
                  {patient.clinicalAlerts.map((a) => (
                    <div
                      key={a.id}
                      style={{
                        background: '#fff1f2',
                        color: '#9f1239',
                        borderRadius: 12,
                        padding: '8px 10px',
                        fontSize: 13.5,
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 7,
                      }}
                    >
                      <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <strong>{a.label}</strong>
                        {a.detail ? ` — ${a.detail}` : ''}
                      </div>
                    </div>
                  ))}
                  {patient.husbandryNotes && formatNotePlainText(patient.husbandryNotes) && (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', whiteSpace: 'pre-line' }}>
                      <strong>Chov / ustájení:</strong> {formatNotePlainText(patient.husbandryNotes)}
                    </div>
                  )}
                  {patient.wildlifeOriginNote && formatNotePlainText(patient.wildlifeOriginNote) && (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', whiteSpace: 'pre-line' }}>
                      <strong>Nález / původ:</strong> {formatNotePlainText(patient.wildlifeOriginNote)}
                    </div>
                  )}
                </div>
              )}

              {sortedVisits.length === 0 && standaloneLedger.length === 0 ? (
                <div className="vet-app-surface" style={{ textAlign: 'center', color: 'var(--vet-text-muted)', fontSize: 14 }}>
                  Zatím bez předchozích návštěv či výdejů léčiv.
                </div>
              ) : (
                sortedVisits.map((v) => {
                  const visitLedger = ledgerByVisitId.get(v.id) ?? [];
                  return (
                    <div key={v.id} className="vet-app-surface" style={{ gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#6358de', fontWeight: 600 }}>
                            <Calendar size={13} />
                            <span className="tabular-nums">{formatCzDate(v.visitDate)}</span>
                            <span style={{ color: 'var(--vet-text-muted)', fontWeight: 500 }}>· {v.visitNumber}</span>
                          </div>
                          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--vet-text)', marginTop: 2 }}>
                            {v.diagnosisText}
                          </div>
                        </div>
                        {v.isSurgery && <Badge tone="info">Chirurgie</Badge>}
                      </div>

                      {v.anamnesis.trim() && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--vet-text-muted)', textTransform: 'uppercase' }}>
                              Anamnéza
                            </span>
                            {onAppendAnamnesis && (
                              <button
                                type="button"
                                className="vet-mobile-chip"
                                style={{
                                  minHeight: 28,
                                  padding: '3px 10px',
                                  fontSize: 12.5,
                                  background: '#efeefc',
                                  color: '#4539c4',
                                  fontWeight: 600,
                                  boxShadow: 'none',
                                }}
                                onClick={() => handleReferenceAnamnesis(v)}
                              >
                                <Plus size={12} />
                                Navázat do anamnézy
                              </button>
                            )}
                          </div>
                          <div style={{ fontSize: 14, lineHeight: '20px', color: 'var(--vet-text)' }}>
                            {v.anamnesis}
                          </div>
                        </div>
                      )}

                      {v.clinicalFindings.trim() && (
                        <div style={{ background: '#f7f8fa', borderRadius: 12, padding: '9px 11px', display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--vet-text-muted)', textTransform: 'uppercase' }}>
                            Klinický nález při návštěvě
                          </span>
                          <div style={{ fontSize: 13.5, lineHeight: '19px', color: 'var(--vet-text)' }}>
                            {v.clinicalFindings}
                          </div>
                        </div>
                      )}

                      {(v.therapySummary.trim() || v.prescriptions.length > 0 || visitLedger.length > 0) && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--vet-text-muted)', textTransform: 'uppercase' }}>
                              Provedená terapie & léčiva
                            </span>
                            {onAppendTherapy && v.therapySummary.trim() && (
                              <button
                                type="button"
                                className="vet-mobile-chip"
                                style={{
                                  minHeight: 28,
                                  padding: '3px 10px',
                                  fontSize: 12.5,
                                  background: '#efeefc',
                                  color: '#4539c4',
                                  fontWeight: 600,
                                  boxShadow: 'none',
                                }}
                                onClick={() => handleReferenceTherapy(v.therapySummary, v.visitDate)}
                              >
                                <Plus size={12} />
                                Navázat do terapie
                              </button>
                            )}
                          </div>
                          {v.therapySummary.trim() && (
                            <div style={{ fontSize: 14, lineHeight: '20px', color: 'var(--vet-text)' }}>
                              {v.therapySummary}
                            </div>
                          )}
                          {v.prescriptions.map((rx) => (
                            <div
                              key={rx.id}
                              style={{
                                background: '#effaf7',
                                borderRadius: 10,
                                padding: '7px 10px',
                                fontSize: 13,
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 8,
                                flexWrap: 'wrap',
                              }}
                            >
                              <div>
                                <strong>{rx.medicineName}</strong> · {rx.dosage}, {rx.frequency}, {rx.duration}
                              </div>
                              {overdueKeys.has(`${v.id}::${rx.medicineName}`) && (
                                <Badge tone="warning">Prošlá kontrola</Badge>
                              )}
                            </div>
                          ))}
                          {visitLedger.map((le) => (
                            <div key={le.id} style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                              Skladový výdej: <strong>{le.medicationName}</strong> ({le.quantity} {le.unit}, šarže {le.batchNumber})
                            </div>
                          ))}
                        </div>
                      )}

                      {v.clientInstructions.trim() && (
                        <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                          <strong>Pokyny majiteli:</strong> {v.clientInstructions}
                        </div>
                      )}

                      {v.privateNotes?.trim() && (
                        <div
                          style={{
                            background: '#fffbeb',
                            color: '#92400e',
                            borderRadius: 12,
                            padding: '8px 10px',
                            fontSize: 13,
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 7,
                          }}
                        >
                          <Lock size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{v.privateNotes}</span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}

          {/* ANAMNESIS SECTION */}
          {section === 'anamnesis' && (
            <>
              {hasPermanentContext && (
                <div className="vet-app-surface" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 14.5 }}>Trvalý klinický kontext pacienta</strong>
                  {patient.clinicalAlerts.map((a) => (
                    <div
                      key={a.id}
                      style={{
                        background: '#fff1f2',
                        color: '#9f1239',
                        borderRadius: 12,
                        padding: '8px 10px',
                        fontSize: 13.5,
                      }}
                    >
                      <strong>{a.label}</strong>
                      {a.detail ? ` — ${a.detail}` : ''}
                    </div>
                  ))}
                  {patient.husbandryNotes && formatNotePlainText(patient.husbandryNotes) && (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', whiteSpace: 'pre-line' }}>
                      {formatNotePlainText(patient.husbandryNotes)}
                    </div>
                  )}
                  {patient.wildlifeOriginNote && formatNotePlainText(patient.wildlifeOriginNote) && (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', whiteSpace: 'pre-line' }}>
                      {formatNotePlainText(patient.wildlifeOriginNote)}
                    </div>
                  )}
                </div>
              )}

              {anamnesisVisits.length === 0 ? (
                <div className="vet-app-surface" style={{ textAlign: 'center', color: 'var(--vet-text-muted)', fontSize: 14 }}>
                  Žádné předchozí záznamy anamnézy.
                </div>
              ) : (
                anamnesisVisits.map((v) => (
                  <div key={v.id} className="vet-app-surface" style={{ gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span className="tabular-nums" style={{ fontSize: 12.5, fontWeight: 600, color: '#6358de' }}>
                        {formatCzDate(v.visitDate)}
                      </span>
                      <Badge tone="neutral">{v.diagnosisText}</Badge>
                    </div>
                    <div style={{ fontSize: 14.5, lineHeight: '21px', color: 'var(--vet-text)' }}>
                      {v.anamnesis}
                    </div>
                    {onAppendAnamnesis && (
                      <div>
                        <button
                          type="button"
                          className="vet-mobile-chip"
                          style={{
                            minHeight: 32,
                            background: '#efeefc',
                            color: '#4539c4',
                            fontWeight: 600,
                            boxShadow: 'none',
                          }}
                          onClick={() => handleReferenceAnamnesis(v)}
                        >
                          <Plus size={13} />
                          Navázat do dnešní anamnézy
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          )}

          {/* THERAPY SECTION */}
          {section === 'therapy' && (
            <>
              {(activeWithdrawals.length > 0 || overdueReviews.length > 0) && (
                <div className="vet-app-surface" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 14.5, color: '#9f1239' }}>Aktivní upozornění k medikaci</strong>
                  {activeWithdrawals.map((w) => (
                    <div key={w.id} style={{ fontSize: 13.5, color: '#92400e', background: '#fffbeb', padding: '7px 10px', borderRadius: 10 }}>
                      <strong>{w.medicationName}</strong> · ochranná lhůta:{' '}
                      {[
                        w.withdrawalEndMeat ? `maso do ${formatCzDate(w.withdrawalEndMeat)}` : null,
                        w.withdrawalEndMilk ? `mléko do ${formatCzDate(w.withdrawalEndMilk)}` : null,
                        w.withdrawalEndEggs ? `vejce do ${formatCzDate(w.withdrawalEndEggs)}` : null,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                  ))}
                  {overdueReviews.map((o) => (
                    <div key={`${o.visitId}-${o.medicineName}`} style={{ fontSize: 13.5, color: '#9f1239', background: '#fff1f2', padding: '7px 10px', borderRadius: 10 }}>
                      Prošlá kontrola medikace: <strong>{o.medicineName}</strong> (termín {formatCzDate(o.nextReviewDate)})
                    </div>
                  ))}
                </div>
              )}

              {therapyVisits.length === 0 && standaloneLedger.length === 0 ? (
                <div className="vet-app-surface" style={{ textAlign: 'center', color: 'var(--vet-text-muted)', fontSize: 14 }}>
                  Žádné předchozí terapie ani výdeje léčiv.
                </div>
              ) : (
                <>
                  {therapyVisits.map((v) => {
                    const visitLedger = ledgerByVisitId.get(v.id) ?? [];
                    const fullTherapyText = [
                      v.therapySummary.trim(),
                      ...v.prescriptions.map((rx) => `${rx.medicineName} (${rx.dosage}, ${rx.frequency})`),
                    ]
                      .filter(Boolean)
                      .join('; ');
                    return (
                      <div key={v.id} className="vet-app-surface" style={{ gap: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span className="tabular-nums" style={{ fontSize: 12.5, fontWeight: 600, color: '#0b996f', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <Syringe size={13} />
                            {formatCzDate(v.visitDate)}
                          </span>
                          <Badge tone="neutral">{v.diagnosisText}</Badge>
                        </div>
                        {v.therapySummary.trim() && (
                          <div style={{ fontSize: 14.5, lineHeight: '21px', color: 'var(--vet-text)' }}>
                            {v.therapySummary}
                          </div>
                        )}
                        {v.prescriptions.map((rx) => (
                          <div key={rx.id} style={{ background: '#effaf7', borderRadius: 10, padding: '7px 10px', fontSize: 13 }}>
                            <strong>{rx.medicineName}</strong> · {rx.dosage}, {rx.frequency}, {rx.duration}
                          </div>
                        ))}
                        {visitLedger.map((le) => (
                          <div key={le.id} style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                            Výdej: {le.medicationName} ({le.quantity} {le.unit}, šarže {le.batchNumber})
                          </div>
                        ))}
                        {onAppendTherapy && fullTherapyText && (
                          <div>
                            <button
                              type="button"
                              className="vet-mobile-chip"
                              style={{
                                minHeight: 32,
                                background: '#efeefc',
                                color: '#4539c4',
                                fontWeight: 600,
                                boxShadow: 'none',
                              }}
                              onClick={() => handleReferenceTherapy(fullTherapyText, v.visitDate)}
                            >
                              <Plus size={13} />
                              Navázat do terapie
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {standaloneLedger.map((le) => (
                    <div key={le.id} className="vet-app-surface" style={{ gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="tabular-nums" style={{ fontSize: 12.5, fontWeight: 600, color: '#0b996f' }}>
                          {formatCzDate(le.recordedAt)}
                        </span>
                        <Badge tone="neutral">Samostatný výdej léku</Badge>
                      </div>
                      <div style={{ fontSize: 14.5, fontWeight: 600 }}>
                        {le.medicationName} · {le.quantity} {le.unit}
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>Šarže {le.batchNumber}</div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}

          {/* FINDINGS SECTION (strictly read-only comparison) */}
          {section === 'findings' && (
            <>
              {findingsVisits.length === 0 ? (
                <div className="vet-app-surface" style={{ textAlign: 'center', color: 'var(--vet-text-muted)', fontSize: 14 }}>
                  Žádné předchozí klinické nálezy k porovnání.
                </div>
              ) : (
                findingsVisits.map((v) => (
                  <div key={v.id} className="vet-app-surface" style={{ gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span className="tabular-nums" style={{ fontSize: 12.5, fontWeight: 600, color: '#6358de', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Stethoscope size={13} />
                        {formatCzDate(v.visitDate)}
                      </span>
                      <Badge tone="neutral">{v.diagnosisText}</Badge>
                    </div>
                    <div style={{ fontSize: 14.5, lineHeight: '21px', color: 'var(--vet-text)' }}>
                      {v.clinicalFindings || 'Bez textového nálezu.'}
                    </div>
                    {v.anesthesiaNote && (
                      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <ClipboardList size={13} />
                        <span>Anestezie: {v.anesthesiaNote}</span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          )}
        </div>
      )}
    </SlideoutDrawer>
  );
};
