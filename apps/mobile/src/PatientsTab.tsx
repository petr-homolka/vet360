import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Receipt,
  Search,
  Stethoscope,
  Syringe,
} from 'lucide-react';
import {
  CATEGORY_SHORT_LABELS,
  type Client,
  type Patient,
  type PatientCategory,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Input,
  PatientQrCard,
  SlideoutDrawer,
  SpeciesIcon,
} from '@vet360/ui';
import {
  buildMapsUrl,
  formatClientAddress,
  formatCzDate,
  getClientPrimaryEmail,
  getClientPrimaryPhone,
  getClientWhatsAppHref,
  todayIso,
} from './helpers.js';
import type { MobileLedgerEntry, MobileVisit } from './types.js';

const CATEGORIES: Array<'ALL' | PatientCategory> = [
  'ALL',
  'COMPANION',
  'EQUINE',
  'LIVESTOCK',
  'EXOTIC',
  'WILDLIFE',
];

export const PatientsTab: React.FC<{
  patients: Patient[];
  clients: Client[];
  visits: MobileVisit[];
  ledger: MobileLedgerEntry[];
  onStartVisit: (patientId: string, clientId: string) => void;
  onDispenseForPatient: (patientId: string) => void;
  onBillPatient: (clientId: string, patientId: string) => void;
}> = ({
  patients,
  clients,
  visits,
  ledger,
  onStartVisit,
  onDispenseForPatient,
  onBillPatient,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | PatientCategory>('ALL');
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const today = todayIso();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (!q) return true;
      const owner = clientMap.get(p.clientId);
      const haystack = [
        p.name,
        p.uid,
        p.speciesName,
        p.breed ?? '',
        owner?.displayName ?? '',
        ...p.externalIds.map((id) => id.value),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [categoryFilter, clientMap, patients, search]);

  const activeClient = selectedPatient ? clientMap.get(selectedPatient.clientId) : undefined;
  const activeVisits = useMemo(
    () => (selectedPatient ? visits.filter((v) => v.patientId === selectedPatient.id).slice(0, 5) : []),
    [selectedPatient, visits]
  );
  const activeLedger = useMemo(
    () => (selectedPatient ? ledger.filter((l) => l.patientId === selectedPatient.id).slice(0, 5) : []),
    [ledger, selectedPatient]
  );

  const ownerPhone = getClientPrimaryPhone(activeClient);
  const ownerEmail = getClientPrimaryEmail(activeClient);
  const ownerWa = getClientWhatsAppHref(activeClient);
  const ownerAddress = formatClientAddress(activeClient);
  const ownerMaps = buildMapsUrl({
    gpsLat: activeClient?.gpsLat,
    gpsLng: activeClient?.gpsLng,
    address: ownerAddress,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Native Large Title */}
      <div className="vet-app-screen-header">
        <div>
          <div className="vet-app-eyebrow">{patients.length} v kartotéce</div>
          <h1 className="vet-app-large-title">Pacienti</h1>
        </div>
      </div>

      {/* Borderless Rounded Search Pill */}
      <div className="vet-app-search-bar">
        <Search
          size={17}
          style={{
            position: 'absolute',
            left: 14,
            top: '50%',
            transform: 'translateY(-50%)',
            color: 'var(--vet-text-muted)',
            pointerEvents: 'none',
          }}
        />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Hledat pacienta, UID, čip nebo majitele…"
          style={{ paddingLeft: 42 }}
        />
      </div>

      {/* 5-category segment pills */}
      <div className="vet-mobile-pill-scroll" role="tablist" aria-label="Kategorie zvířat">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`vet-mobile-chip ${categoryFilter === cat ? 'vet-mobile-chip-active' : ''}`}
            onClick={() => setCategoryFilter(cat)}
          >
            {cat === 'ALL' ? `Vše (${patients.length})` : CATEGORY_SHORT_LABELS[cat]}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="vet-app-surface" style={{ textAlign: 'center', color: 'var(--vet-text-muted)' }}>
          Žádný pacient neodpovídá filtru.
        </div>
      ) : (
        <div className="vet-app-list-group">
          {filtered.map((p) => {
            const owner = clientMap.get(p.clientId);
            return (
              <button
                key={p.id}
                type="button"
                className="vet-app-list-row"
                onClick={() => setSelectedPatient(p)}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0, flex: 1 }}>
                  <span
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 12,
                      background: p.clinicalAlerts.length > 0 ? '#fff1f2' : '#f4f5f7',
                      color: p.clinicalAlerts.length > 0 ? '#9f1239' : 'var(--vet-text-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: 2,
                    }}
                  >
                    <SpeciesIcon category={p.category} size={18} />
                  </span>

                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 16, color: 'var(--vet-text)' }}>{p.name}</strong>
                      <span className="tabular-nums" style={{ fontSize: 11.5, color: 'var(--vet-text-muted)' }}>
                        {p.uid}
                      </span>
                    </div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 1 }}>
                      {p.speciesName}
                      {p.breed ? ` · ${p.breed}` : ''}
                    </div>
                    {owner && (
                      <div style={{ fontSize: 13, color: 'var(--vet-text)', marginTop: 2 }}>
                        {owner.displayName}
                      </div>
                    )}

                    {(p.clinicalAlerts.length > 0 || p.isFoodProducing || p.isGroup) && (
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                        {p.clinicalAlerts.length > 0 && (
                          <Badge tone="danger">
                            {p.clinicalAlerts.map((a) => a.label).join(' · ')}
                          </Badge>
                        )}
                        {p.isFoodProducing && <Badge tone="warning">Potravinový</Badge>}
                        {p.isGroup && <Badge tone="info">Skupina {p.animalCount} ks</Badge>}
                      </div>
                    )}
                  </div>
                </div>

                <ChevronRight size={18} color="#9ca3af" style={{ flexShrink: 0 }} />
              </button>
            );
          })}
        </div>
      )}

      {/* Patient Detail Bottom Sheet (strictly NO circular avatars in header) */}
      <SlideoutDrawer
        open={Boolean(selectedPatient)}
        onClose={() => setSelectedPatient(null)}
        title={selectedPatient ? `${selectedPatient.name} · ${selectedPatient.uid}` : ''}
        subtitle={
          selectedPatient
            ? `${selectedPatient.speciesName}${selectedPatient.breed ? ` · ${selectedPatient.breed}` : ''}`
            : undefined
        }
        width={430}
      >
        {selectedPatient && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {selectedPatient.clinicalAlerts.length > 0 && (
              <div
                style={{
                  background: '#fff1f2',
                  borderRadius: 14,
                  padding: '10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  color: '#9f1239',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                  <AlertTriangle size={16} />
                  <span>Klinická upozornění</span>
                </div>
                {selectedPatient.clinicalAlerts.map((a) => (
                  <div key={a.id} style={{ fontSize: 14 }}>
                    <strong>{a.label}</strong>
                    {a.detail ? ` — ${a.detail}` : ''}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              <Button
                style={{ minHeight: 44, padding: '6px 8px', fontSize: 13.5, borderRadius: 14 }}
                onClick={() => {
                  const p = selectedPatient;
                  setSelectedPatient(null);
                  onStartVisit(p.id, p.clientId);
                }}
              >
                <Stethoscope size={15} />
                Návštěva
              </Button>
              <Button
                variant="secondary"
                style={{ minHeight: 44, padding: '6px 8px', fontSize: 13.5, borderRadius: 14 }}
                onClick={() => {
                  const p = selectedPatient;
                  setSelectedPatient(null);
                  onDispenseForPatient(p.id);
                }}
              >
                <Syringe size={15} />
                Vydat lék
              </Button>
              <Button
                variant="secondary"
                style={{ minHeight: 44, padding: '6px 8px', fontSize: 13.5, borderRadius: 14 }}
                onClick={() => {
                  const p = selectedPatient;
                  setSelectedPatient(null);
                  onBillPatient(p.clientId, p.id);
                }}
              >
                <Receipt size={15} />
                Doklad
              </Button>
            </div>

            {activeClient && (
              <div
                style={{
                  background: '#f4f5f7',
                  borderRadius: 18,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--vet-text-muted)', textTransform: 'uppercase' }}>
                  Majitel / chovatel
                </div>
                <strong style={{ fontSize: 16 }}>{activeClient.displayName}</strong>
                {ownerAddress && (
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', display: 'flex', gap: 6 }}>
                    <MapPin size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{ownerAddress}</span>
                  </div>
                )}
                {activeClient.arrivalNote && (
                  <div className="vet-mobile-arrival-note">{activeClient.arrivalNote}</div>
                )}

                <div className="vet-mobile-action-row" style={{ marginTop: 4 }}>
                  {ownerPhone ? (
                    <a href={`tel:${ownerPhone.replace(/\s+/g, '')}`} className="vet-app-quick-tile">
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff' }}>
                        <Phone size={16} />
                      </span>
                      <span>Volat</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff' }}>
                        <Phone size={16} />
                      </span>
                      <span>Volat</span>
                    </span>
                  )}

                  {ownerWa ? (
                    <a href={ownerWa} target="_blank" rel="noopener noreferrer" className="vet-app-quick-tile">
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff' }}>
                        <MessageCircle size={16} />
                      </span>
                      <span>WhatsApp</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff' }}>
                        <MessageCircle size={16} />
                      </span>
                      <span>WA</span>
                    </span>
                  )}

                  {ownerEmail ? (
                    <a href={`mailto:${ownerEmail}`} className="vet-app-quick-tile">
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff', color: '#6358de' }}>
                        <Mail size={16} />
                      </span>
                      <span>E-mail</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff', color: '#6358de' }}>
                        <Mail size={16} />
                      </span>
                      <span>E-mail</span>
                    </span>
                  )}

                  {ownerMaps ? (
                    <a href={ownerMaps} target="_blank" rel="noopener noreferrer" className="vet-app-quick-tile">
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff' }}>
                        <Navigation size={16} />
                      </span>
                      <span>Mapa</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon" style={{ background: '#ffffff' }}>
                        <Navigation size={16} />
                      </span>
                      <span>Mapa</span>
                    </span>
                  )}
                </div>
              </div>
            )}

            {activeLedger.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <strong style={{ fontSize: 15 }}>Léková kniha a ochranné lhůty</strong>
                {activeLedger.map((entry) => {
                  const hasActiveWithdrawal =
                    (entry.withdrawalEndMeat && entry.withdrawalEndMeat >= today) ||
                    (entry.withdrawalEndMilk && entry.withdrawalEndMilk >= today) ||
                    (entry.withdrawalEndEggs && entry.withdrawalEndEggs >= today);
                  return (
                    <div
                      key={entry.id}
                      style={{
                        background: '#f4f5f7',
                        borderRadius: 14,
                        padding: '10px 12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ fontSize: 14 }}>{entry.medicationName}</strong>
                        <span className="tabular-nums" style={{ fontSize: 13 }}>
                          {entry.quantity} {entry.unit}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        Šarže {entry.batchNumber} · {formatCzDate(entry.recordedAt)}
                      </div>
                      {hasActiveWithdrawal && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          {entry.withdrawalEndMeat && (
                            <Badge tone="warning">Maso do {formatCzDate(entry.withdrawalEndMeat)}</Badge>
                          )}
                          {entry.withdrawalEndMilk && (
                            <Badge tone="warning">Mléko do {formatCzDate(entry.withdrawalEndMilk)}</Badge>
                          )}
                          {entry.withdrawalEndEggs && (
                            <Badge tone="warning">Vejce do {formatCzDate(entry.withdrawalEndEggs)}</Badge>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 15 }}>Poslední návštěvy ({activeVisits.length})</strong>
              {activeVisits.length === 0 ? (
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>Zatím bez uložených návštěv.</div>
              ) : (
                activeVisits.map((v) => (
                  <div
                    key={v.id}
                    style={{
                      background: '#f4f5f7',
                      borderRadius: 14,
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ fontSize: 14 }}>{v.diagnosisText}</strong>
                      <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                        {formatCzDate(v.visitDate)}
                      </span>
                    </div>
                    {v.therapySummary && (
                      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>{v.therapySummary}</div>
                    )}
                  </div>
                ))
              )}
            </div>

            {selectedPatient.externalIds.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong style={{ fontSize: 15 }}>Identifikátory</strong>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {selectedPatient.externalIds.map((ext, i) => (
                    <Badge key={`${ext.type}-${i}`} tone="neutral">
                      {ext.type}: {ext.value}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <PatientQrCard patient={selectedPatient} ownerName={activeClient?.displayName} frameless />
          </div>
        )}
      </SlideoutDrawer>
    </div>
  );
};
