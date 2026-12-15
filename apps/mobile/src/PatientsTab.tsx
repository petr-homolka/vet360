import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronRight,
  ImagePlus,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  Receipt,
  ScanLine,
  Search,
  Sparkles,
  Stethoscope,
  Syringe,
  Trash2,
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
  Field,
  Input,
  PatientQrCard,
  SlideoutDrawer,
  SpeciesIcon,
} from '@vet360/ui';
import {
  buildMapsUrl,
  formatClientAddress,
  formatCzDate,
  formatCzDateTime,
  getClientPrimaryEmail,
  getClientPrimaryPhone,
  getClientWhatsAppHref,
  todayIso,
} from './helpers.js';
import { PatientHistorySheet, type HistorySection } from './PatientHistorySheet.js';
import { compressImageFileToDataUrl } from './photoUtils.js';
import type { MobileLedgerEntry, MobileOverdueReview, MobilePatientPhoto, MobileVisit } from './types.js';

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
  overdueReviews?: MobileOverdueReview[];
  externalOpenPatientId?: string;
  onClearExternalOpenPatient?: () => void;
  onOpenAi: (ctxPatient?: Patient | null) => void;
  onOpenScanner: () => void;
  onOpenQuickCreate: () => void;
  onLoadPhotos: (patientId: string) => Promise<MobilePatientPhoto[]>;
  onUploadPhoto: (
    patientId: string,
    input: { caption: string; dataUrl: string }
  ) => Promise<MobilePatientPhoto | null>;
  onDeletePhoto: (photoId: string) => Promise<void>;
  onStartVisit: (patientId: string, clientId: string) => void;
  onDispenseForPatient: (patientId: string) => void;
  onBillPatient: (clientId: string, patientId: string) => void;
}> = ({
  patients,
  clients,
  visits,
  ledger,
  overdueReviews = [],
  externalOpenPatientId,
  onClearExternalOpenPatient,
  onOpenAi,
  onOpenScanner,
  onOpenQuickCreate,
  onLoadPhotos,
  onUploadPhoto,
  onDeletePhoto,
  onStartVisit,
  onDispenseForPatient,
  onBillPatient,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | PatientCategory>('ALL');
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySection, setHistorySection] = useState<HistorySection>('all');

  // Patient photo documentation state
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [photos, setPhotos] = useState<MobilePatientPhoto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [pendingDataUrl, setPendingDataUrl] = useState<string | null>(null);
  const [pendingCaption, setPendingCaption] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [viewerPhoto, setViewerPhoto] = useState<MobilePatientPhoto | null>(null);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const today = todayIso();

  useEffect(() => {
    if (!externalOpenPatientId) return;
    const target = patients.find((p) => p.id === externalOpenPatientId);
    if (target) {
      setSelectedPatient(target);
      onClearExternalOpenPatient?.();
    }
  }, [externalOpenPatientId, onClearExternalOpenPatient, patients]);

  const fetchPatientPhotos = useCallback(
    async (patId: string) => {
      setPhotosLoading(true);
      setPhotoError(null);
      try {
        const list = await onLoadPhotos(patId);
        setPhotos(list);
      } catch {
        setPhotos([]);
      } finally {
        setPhotosLoading(false);
      }
    },
    [onLoadPhotos]
  );

  useEffect(() => {
    setPendingDataUrl(null);
    setPendingCaption('');
    setViewerPhoto(null);
    if (!selectedPatient) {
      setPhotos([]);
      return;
    }
    void fetchPatientPhotos(selectedPatient.id);
  }, [fetchPatientPhotos, selectedPatient]);

  const handlePickedPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setPendingDataUrl(dataUrl);
      setPendingCaption('');
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Fotografii se nepodařilo načíst.');
    }
  };

  const handleSavePhoto = async () => {
    if (!selectedPatient || !pendingDataUrl) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      const saved = await onUploadPhoto(selectedPatient.id, {
        caption: pendingCaption.trim() || 'Terénní fotografie',
        dataUrl: pendingDataUrl,
      });
      setPendingDataUrl(null);
      setPendingCaption('');
      if (saved) {
        setPhotos((prev) => [saved, ...prev]);
      } else {
        await fetchPatientPhotos(selectedPatient.id);
      }
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Uložení fotografie se nezdařilo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = async (photoId: string) => {
    setPhotoBusy(true);
    try {
      await onDeletePhoto(photoId);
      setPhotos((prev) => prev.filter((p) => p.id !== photoId));
      setViewerPhoto(null);
    } finally {
      setPhotoBusy(false);
    }
  };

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
    () =>
      selectedPatient
        ? visits
            .filter((v) => v.patientId === selectedPatient.id)
            .sort((a, b) => b.visitDate.localeCompare(a.visitDate))
        : [],
    [selectedPatient, visits]
  );
  const activeLedger = useMemo(
    () =>
      selectedPatient
        ? ledger
            .filter((l) => l.patientId === selectedPatient.id)
            .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        : [],
    [ledger, selectedPatient]
  );
  const activeOverdue = useMemo(
    () => (selectedPatient ? overdueReviews.filter((o) => o.patientId === selectedPatient.id) : []),
    [overdueReviews, selectedPatient]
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
      {/* Native Large Title + Scanner & Quick Create */}
      <div className="vet-app-screen-header">
        <h1 className="vet-app-large-title">Pacienti</h1>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="vet-app-icon-btn"
            aria-label="AI Terénní kopilot"
            title="AI Terénní kopilot"
            onClick={() => onOpenAi(selectedPatient)}
          >
            <Sparkles size={17} strokeWidth={2} color="#6358de" />
          </button>
          <button
            type="button"
            className="vet-app-icon-btn"
            aria-label="Naskenovat QR nebo čip"
            title="Naskenovat QR nebo čip"
            onClick={onOpenScanner}
          >
            <ScanLine size={18} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="vet-app-icon-btn"
            aria-label="Nový pacient nebo klient"
            title="Nový pacient nebo klient"
            onClick={onOpenQuickCreate}
          >
            <Plus size={19} strokeWidth={2.1} />
          </button>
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
        onClose={() => {
          if (!historyOpen && !viewerPhoto) setSelectedPatient(null);
        }}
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
              <div className="vet-app-surface" style={{ gap: 8 }}>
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
                      <span className="vet-app-quick-icon">
                        <Phone size={16} />
                      </span>
                      <span>Volat</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon">
                        <Phone size={16} />
                      </span>
                      <span>Volat</span>
                    </span>
                  )}

                  {ownerWa ? (
                    <a href={ownerWa} target="_blank" rel="noopener noreferrer" className="vet-app-quick-tile">
                      <span className="vet-app-quick-icon">
                        <MessageCircle size={16} />
                      </span>
                      <span>WhatsApp</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon">
                        <MessageCircle size={16} />
                      </span>
                      <span>WA</span>
                    </span>
                  )}

                  {ownerEmail ? (
                    <a href={`mailto:${ownerEmail}`} className="vet-app-quick-tile">
                      <span className="vet-app-quick-icon" style={{ color: '#6358de' }}>
                        <Mail size={16} />
                      </span>
                      <span>E-mail</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon" style={{ color: '#6358de' }}>
                        <Mail size={16} />
                      </span>
                      <span>E-mail</span>
                    </span>
                  )}

                  {ownerMaps ? (
                    <a href={ownerMaps} target="_blank" rel="noopener noreferrer" className="vet-app-quick-tile">
                      <span className="vet-app-quick-icon">
                        <Navigation size={16} />
                      </span>
                      <span>Mapa</span>
                    </a>
                  ) : (
                    <span className="vet-app-quick-tile" style={{ opacity: 0.4 }}>
                      <span className="vet-app-quick-icon">
                        <Navigation size={16} />
                      </span>
                      <span>Mapa</span>
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Photo Documentation Section */}
            <div className="vet-app-surface" style={{ gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <strong style={{ fontSize: 15 }}>Fotodokumentace ({photos.length})</strong>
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
                    Z galerie
                  </button>
                </div>
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  onChange={handlePickedPhoto}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handlePickedPhoto}
                />
              </div>

              {pendingDataUrl && (
                <div
                  style={{
                    background: '#f4f5f7',
                    borderRadius: 16,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <img
                    src={pendingDataUrl}
                    alt="Náhled nové fotografie"
                    style={{
                      width: '100%',
                      maxHeight: 200,
                      objectFit: 'cover',
                      borderRadius: 12,
                    }}
                  />
                  <Field label="Popis fotografie">
                    <Input
                      value={pendingCaption}
                      onChange={(e) => setPendingCaption(e.target.value)}
                      placeholder="Např. Rána před suturou, kopyto PZ…"
                    />
                  </Field>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button
                      size="sm"
                      disabled={photoBusy}
                      style={{ flex: 1, borderRadius: 12 }}
                      onClick={handleSavePhoto}
                    >
                      {photoBusy ? 'Ukládám…' : 'Uložit fotku'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setPendingDataUrl(null)}
                    >
                      Zrušit
                    </Button>
                  </div>
                </div>
              )}

              {photoError && <Badge tone="danger">{photoError}</Badge>}

              {photosLoading ? (
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Načítám fotografie…</div>
              ) : photos.length === 0 ? (
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                  Zatím bez pořízených fotografií.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  {photos.map((photo) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => setViewerPhoto(photo)}
                      style={{
                        position: 'relative',
                        border: 'none',
                        padding: 0,
                        borderRadius: 14,
                        overflow: 'hidden',
                        aspectRatio: '4 / 3',
                        background: '#e5e7eb',
                        cursor: 'pointer',
                      }}
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.caption}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                      <span
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          padding: '5px 8px',
                          background: 'linear-gradient(transparent, rgba(27,27,27,0.78))',
                          color: '#ffffff',
                          fontSize: 11.5,
                          fontWeight: 600,
                          textAlign: 'left',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {photo.caption}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeLedger.length > 0 && (
              <div className="vet-app-surface" style={{ gap: 8 }}>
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

            <div className="vet-app-surface" style={{ gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 15 }}>Klinická historie ({activeVisits.length})</strong>
                {(activeVisits.length > 0 || activeLedger.length > 0) && (
                  <button
                    type="button"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--vet-iris)',
                      fontFamily: 'inherit',
                      fontSize: 13.5,
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      cursor: 'pointer',
                      padding: '8px 4px',
                      minHeight: 40,
                    }}
                    onClick={() => {
                      setHistorySection('all');
                      setHistoryOpen(true);
                    }}
                  >
                    Celá historie
                    <ChevronRight size={15} />
                  </button>
                )}
              </div>
              {activeVisits.length === 0 ? (
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>Zatím bez uložených návštěv.</div>
              ) : (
                activeVisits.slice(0, 4).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setHistorySection('all');
                      setHistoryOpen(true);
                    }}
                    style={{
                      background: '#f4f5f7',
                      border: 'none',
                      borderRadius: 14,
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      cursor: 'pointer',
                      width: '100%',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ fontSize: 14, color: 'var(--vet-text)' }}>{v.diagnosisText}</strong>
                      <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--vet-text-muted)', flexShrink: 0 }}>
                        {formatCzDate(v.visitDate)}
                      </span>
                    </div>
                    {v.anamnesis && (
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        {v.anamnesis.slice(0, 95)}{v.anamnesis.length > 95 ? '…' : ''}
                      </div>
                    )}
                    {v.therapySummary && (
                      <div style={{ fontSize: 13, color: 'var(--vet-text)' }}>{v.therapySummary}</div>
                    )}
                  </button>
                ))
              )}
            </div>

            {selectedPatient.externalIds.length > 0 && (
              <div className="vet-app-surface" style={{ gap: 8 }}>
                <strong style={{ fontSize: 15 }}>Identifikátory</strong>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {selectedPatient.externalIds.map((ext, i) => {
                    const extLabels: Record<string, string> = {
                      CHIP: 'Číslo čipu',
                      EQUINE_UELN: 'UELN',
                      PASSPORT: 'Pas',
                      EAR_TAG: 'Ušní známka',
                      TATTOO: 'Tetování',
                      RING: 'Kroužek',
                      CITES: 'CITES',
                    };
                    return (
                      <Badge key={`${ext.type}-${i}`} tone="neutral">
                        {extLabels[ext.type] ?? ext.type}: {ext.value}
                      </Badge>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="vet-app-surface" style={{ padding: 4 }}>
              <PatientQrCard patient={selectedPatient} ownerName={activeClient?.displayName} frameless />
            </div>
          </div>
        )}
      </SlideoutDrawer>

      {/* Fullscreen Photo Detail Sheet */}
      <SlideoutDrawer
        open={Boolean(viewerPhoto)}
        onClose={() => setViewerPhoto(null)}
        title={viewerPhoto?.caption ?? 'Fotografie'}
        subtitle={viewerPhoto ? formatCzDateTime(viewerPhoto.takenAt) : undefined}
        width={430}
        footer={
          viewerPhoto && (
            <Button
              variant="danger"
              disabled={photoBusy}
              style={{ width: '100%', borderRadius: 14 }}
              onClick={() => handleRemovePhoto(viewerPhoto.id)}
            >
              <Trash2 size={16} />
              Smazat fotografii
            </Button>
          )
        }
      >
        {viewerPhoto && (
          <img
            src={viewerPhoto.dataUrl}
            alt={viewerPhoto.caption}
            style={{
              width: '100%',
              borderRadius: 16,
              maxHeight: '58dvh',
              objectFit: 'contain',
              background: '#14171a',
            }}
          />
        )}
      </SlideoutDrawer>

      <PatientHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        patient={selectedPatient}
        visits={activeVisits}
        ledger={activeLedger}
        overdueReviews={activeOverdue}
        initialSection={historySection}
      />
    </div>
  );
};
