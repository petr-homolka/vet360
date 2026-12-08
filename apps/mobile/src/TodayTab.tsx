import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import type { CalendarEvent, Client, Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Field,
  formatPriority,
  Input,
  Select,
  SlideoutDrawer,
  SpeciesIcon,
  Textarea,
} from '@vet360/ui';
import {
  buildDelayMessage,
  buildDelaySmsHref,
  buildMapsUrl,
  formatClientAddress,
  formatCzDate,
  formatCzTime,
  getClientPrimaryPhone,
  getClientWhatsAppHref,
} from './helpers.js';

function formatTodayEyebrow(): string {
  try {
    const raw = new Date().toLocaleDateString('cs-CZ', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  } catch {
    return 'Dnešní přehled';
  }
}

export const TodayTab: React.FC<{
  calendar: CalendarEvent[];
  clients: Client[];
  patients: Patient[];
  openedVanCount: number;
  alertsCount: number;
  vetName: string;
  onStartVisit: (patientId?: string, clientId?: string) => void;
  onCompleteStop: (eventId: string) => Promise<void>;
  onCreateNote: (input: { clientId?: string; title: string; description?: string }) => Promise<void>;
  onOpenStock: () => void;
  onOpenAlerts: () => void;
  onOpenScanner: () => void;
  onOpenAccount: () => void;
  onOpenAi: (ctxPatient?: Patient | null, initialPrompt?: string) => void;
}> = ({
  calendar,
  clients,
  patients,
  openedVanCount,
  alertsCount,
  vetName,
  onStartVisit,
  onCompleteStop,
  onCreateNote,
  onOpenStock,
  onOpenAlerts,
  onOpenScanner,
  onOpenAccount,
  onOpenAi,
}) => {
  const [filter, setFilter] = useState<'scheduled' | 'completed' | 'all'>('scheduled');
  const [delayOpen, setDelayOpen] = useState(false);
  const [noteDrawerOpen, setNoteDrawerOpen] = useState(false);
  const [noteClientId, setNoteClientId] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);

  const routeStops = useMemo(() => {
    return calendar
      .filter((ev) => ev.status !== 'alert' && ev.layer !== 'inventory_expiry' && ev.layer !== 'legislation')
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
  }, [calendar]);

  const scheduledStops = useMemo(
    () => routeStops.filter((ev) => ev.status === 'scheduled'),
    [routeStops]
  );

  const nextStop = scheduledStops[0] ?? null;

  const filteredStops = useMemo(() => {
    if (filter === 'scheduled') {
      return nextStop ? scheduledStops.filter((s) => s.id !== nextStop.id) : scheduledStops;
    }
    if (filter === 'completed') {
      return routeStops.filter((s) => s.status === 'completed');
    }
    return routeStops.filter((s) => !nextStop || s.id !== nextStop.id);
  }, [filter, nextStop, routeStops, scheduledStops]);

  const handleComplete = async (id: string) => {
    setCompletingId(id);
    try {
      await onCompleteStop(id);
    } finally {
      setCompletingId(null);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    setSavingNote(true);
    try {
      await onCreateNote({
        clientId: noteClientId || undefined,
        title: noteTitle.trim(),
        description: noteBody.trim() || undefined,
      });
      setNoteTitle('');
      setNoteBody('');
      setNoteClientId('');
      setNoteDrawerOpen(false);
    } finally {
      setSavingNote(false);
    }
  };

  const renderStopContext = (ev: CalendarEvent) => {
    const client = ev.clientId ? clientMap.get(ev.clientId) : undefined;
    const patient = ev.patientId ? patientMap.get(ev.patientId) : undefined;
    const address = ev.address || formatClientAddress(client);
    const mapsUrl = buildMapsUrl({
      gpsLat: ev.gpsLat ?? client?.gpsLat,
      gpsLng: ev.gpsLng ?? client?.gpsLng,
      address,
    });
    const phone = getClientPrimaryPhone(client);
    const waHref = getClientWhatsAppHref(client);
    return { client, patient, address, mapsUrl, phone, waHref };
  };

  const heroCtx = nextStop ? renderStopContext(nextStop) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Native Large Screen Title + Right Squircle Controls */}
      <div className="vet-app-screen-header">
        <div>
          <div className="vet-app-eyebrow">{formatTodayEyebrow()}</div>
          <h1 className="vet-app-large-title">Dnes</h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="vet-app-icon-btn"
            aria-label="AI Terénní kopilot"
            title="AI Terénní kopilot"
            onClick={() => onOpenAi(heroCtx?.patient ?? null)}
          >
            <Sparkles size={17} strokeWidth={2} color="#6358de" />
          </button>
          <button
            type="button"
            className="vet-app-icon-btn"
            aria-label="Naskenovat QR nebo kód"
            title="Naskenovat QR nebo kód"
            onClick={onOpenScanner}
          >
            <ScanLine size={18} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="vet-app-icon-btn"
            aria-label="Přidat rychlý výjezd"
            title="Přidat rychlý výjezd"
            onClick={() => setNoteDrawerOpen(true)}
          >
            <Plus size={19} strokeWidth={2.1} />
          </button>
          <button
            type="button"
            className="vet-app-icon-btn"
            aria-label="Účet a synchronizace"
            title="Účet a synchronizace"
            onClick={onOpenAccount}
          >
            <SlidersHorizontal size={18} strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* 3 Borderless Bento KPI Tiles */}
      <div className="vet-mobile-kpi-grid">
        <div className="vet-app-kpi-tile">
          <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', fontWeight: 500 }}>
            Výjezdy
          </span>
          <strong className="tabular-nums" style={{ fontSize: 23, lineHeight: '28px', color: 'var(--vet-text)' }}>
            {scheduledStops.length}
          </strong>
        </div>

        <button
          type="button"
          className="vet-app-kpi-tile vet-app-kpi-clickable"
          onClick={onOpenStock}
        >
          <span
            style={{
              fontSize: 12.5,
              color: 'var(--vet-text-muted)',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            {openedVanCount > 0 && <span className="vet-stock-opened-dot" aria-hidden="true" />}
            Otevřeno
          </span>
          <strong
            className="tabular-nums"
            style={{
              fontSize: 23,
              lineHeight: '28px',
              color: openedVanCount > 0 ? '#92400e' : 'var(--vet-text)',
            }}
          >
            {openedVanCount}
          </strong>
        </button>

        <button
          type="button"
          className="vet-app-kpi-tile vet-app-kpi-clickable"
          onClick={onOpenAlerts}
        >
          <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', fontWeight: 500 }}>
            Hlídání
          </span>
          <strong
            className="tabular-nums"
            style={{
              fontSize: 23,
              lineHeight: '28px',
              color: alertsCount > 0 ? '#b51d37' : '#0b996f',
            }}
          >
            {alertsCount}
          </strong>
        </button>
      </div>

      {/* Hero Next Stop Card with Native Green Header Band */}
      {nextStop && heroCtx ? (
        <section className="vet-app-hero-card" aria-label="Další výjezd na trase">
          <div className="vet-app-hero-band">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span style={{ fontSize: 11.5, fontWeight: 600, opacity: 0.88, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Další zastávka
              </span>
              <strong className="tabular-nums" style={{ fontSize: 15 }}>
                {formatCzDate(nextStop.startAt)} · {formatCzTime(nextStop.startAt)}
              </strong>
            </div>
            {nextStop.priority && (
              <span
                style={{
                  background: 'rgba(255, 255, 255, 0.2)',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                {formatPriority(nextStop.priority)}
              </span>
            )}
          </div>

          <div className="vet-app-hero-body">
            <div>
              <h2 style={{ margin: 0, fontSize: 20, lineHeight: '26px', fontWeight: 700, color: 'var(--vet-text)' }}>
                {nextStop.title}
              </h2>
              {heroCtx.client && (
                <div style={{ marginTop: 4, fontSize: 15, fontWeight: 600, color: 'var(--vet-text)' }}>
                  {heroCtx.client.displayName}
                </div>
              )}
              {heroCtx.address && (
                <div
                  style={{
                    marginTop: 3,
                    fontSize: 13.5,
                    color: 'var(--vet-text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <MapPin size={14} style={{ flexShrink: 0 }} />
                  <span>{heroCtx.address}</span>
                </div>
              )}
              {heroCtx.patient && (
                <div
                  style={{
                    marginTop: 10,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: '6px 11px',
                    borderRadius: 12,
                    background: '#f4f5f7',
                    fontSize: 13.5,
                    fontWeight: 600,
                  }}
                >
                  <SpeciesIcon category={heroCtx.patient.category} size={15} />
                  <span>
                    {heroCtx.patient.name} ({heroCtx.patient.speciesName})
                  </span>
                  <span className="tabular-nums" style={{ color: 'var(--vet-text-muted)', fontSize: 12, fontWeight: 500 }}>
                    {heroCtx.patient.uid}
                  </span>
                </div>
              )}
            </div>

            {heroCtx.patient && heroCtx.patient.clinicalAlerts.length > 0 && (
              <div
                style={{
                  background: '#fff1f2',
                  borderRadius: 14,
                  padding: '9px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13.5,
                  color: '#9f1239',
                  fontWeight: 600,
                }}
              >
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>{heroCtx.patient.clinicalAlerts.map((a) => a.label).join(' · ')}</span>
              </div>
            )}

            {heroCtx.client?.arrivalNote && (
              <div className="vet-mobile-arrival-note">
                <MapPin size={15} style={{ color: '#056b4c', flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: '#056b4c' }}>Poznámka k příjezdu</div>
                  <div>{heroCtx.client.arrivalNote}</div>
                </div>
              </div>
            )}

            {/* 4 Borderless Squircle Quick Actions */}
            <div className="vet-mobile-action-row">
              {heroCtx.mapsUrl ? (
                <a
                  href={heroCtx.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vet-app-quick-tile"
                >
                  <span className="vet-app-quick-icon">
                    <Navigation size={18} />
                  </span>
                  <span>Navigovat</span>
                </a>
              ) : (
                <span className="vet-app-quick-tile" style={{ opacity: 0.4, cursor: 'default' }}>
                  <span className="vet-app-quick-icon">
                    <Navigation size={18} />
                  </span>
                  <span>Bez GPS</span>
                </span>
              )}

              {heroCtx.phone ? (
                <a href={`tel:${heroCtx.phone.replace(/\s+/g, '')}`} className="vet-app-quick-tile">
                  <span className="vet-app-quick-icon">
                    <Phone size={18} />
                  </span>
                  <span>Volat</span>
                </a>
              ) : (
                <span className="vet-app-quick-tile" style={{ opacity: 0.4, cursor: 'default' }}>
                  <span className="vet-app-quick-icon">
                    <Phone size={18} />
                  </span>
                  <span>Bez tel.</span>
                </span>
              )}

              {heroCtx.waHref ? (
                <a
                  href={heroCtx.waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vet-app-quick-tile"
                >
                  <span className="vet-app-quick-icon">
                    <MessageCircle size={18} />
                  </span>
                  <span>WhatsApp</span>
                </a>
              ) : (
                <span className="vet-app-quick-tile" style={{ opacity: 0.4, cursor: 'default' }}>
                  <span className="vet-app-quick-icon">
                    <MessageCircle size={18} />
                  </span>
                  <span>WhatsApp</span>
                </span>
              )}

              <button
                type="button"
                className={`vet-app-quick-tile ${delayOpen ? 'vet-app-quick-tile-active' : ''}`}
                onClick={() => setDelayOpen((v) => !v)}
              >
                <span className="vet-app-quick-icon">
                  <Clock size={18} />
                </span>
                <span>Zpoždění</span>
              </button>
            </div>

            {delayOpen && (heroCtx.phone || heroCtx.waHref) && (
              <div
                style={{
                  background: '#efeefc',
                  borderRadius: 16,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 600, color: '#4539c4' }}>
                  Odeslat zprávu o zpoždění:
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {heroCtx.phone && (
                    <>
                      <a
                        href={buildDelaySmsHref(heroCtx.phone, 15, vetName)}
                        className="vet-mobile-chip"
                        style={{ textDecoration: 'none' }}
                      >
                        SMS +15 min
                      </a>
                      <a
                        href={buildDelaySmsHref(heroCtx.phone, 30, vetName)}
                        className="vet-mobile-chip"
                        style={{ textDecoration: 'none' }}
                      >
                        SMS +30 min
                      </a>
                    </>
                  )}
                  {heroCtx.client && heroCtx.waHref && (
                    <a
                      href={getClientWhatsAppHref(heroCtx.client, buildDelayMessage(15, vetName)) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="vet-mobile-chip"
                      style={{ textDecoration: 'none' }}
                    >
                      WhatsApp +15 min
                    </a>
                  )}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  style={{ flex: 1, minHeight: 46, borderRadius: 16 }}
                  onClick={() => onStartVisit(heroCtx.patient?.id, nextStop.clientId)}
                >
                  <Stethoscope size={16} />
                  Zahájit návštěvu
                </Button>
                <button
                  type="button"
                  disabled={completingId === nextStop.id}
                  onClick={() => handleComplete(nextStop.id)}
                  title="Označit jako hotové"
                  style={{
                    height: 46,
                    padding: '0 14px',
                    borderRadius: 16,
                    border: 'none',
                    background: '#f4f5f7',
                    color: 'var(--vet-text)',
                    fontFamily: 'inherit',
                    fontSize: 14,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <Check size={16} color="#0b996f" />
                  Hotovo
                </button>
              </div>

              <button
                type="button"
                title="OK, jsem tady · nadiktovat vše pomocí AI"
                onClick={() =>
                  onOpenAi(
                    heroCtx.patient ?? null,
                    heroCtx.client
                      ? `Jsem na místě u ${heroCtx.client.displayName}${heroCtx.patient ? `, pacient ${heroCtx.patient.name}` : ''}. `
                      : undefined
                  )
                }
                style={{
                  width: '100%',
                  height: 42,
                  padding: '0 14px',
                  borderRadius: 14,
                  border: 'none',
                  background: '#efeefc',
                  color: '#4539c4',
                  fontFamily: 'inherit',
                  fontSize: 13.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Sparkles size={15} />
                OK, jsem tady · Nadiktovat vše (AI)
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="vet-app-surface" style={{ alignItems: 'center', textAlign: 'center', padding: 24 }}>
          <strong style={{ fontSize: 17 }}>Dnes bez naplánovaných výjezdů</strong>
          <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
            Můžete zahájit novou návštěvu v terénu nebo přidat poznámku do trasy.
          </span>
          <Button style={{ borderRadius: 16 }} onClick={() => onStartVisit()}>
            <Stethoscope size={16} />
            Nová návštěva
          </Button>
        </div>
      )}

      {/* iOS Segmented Filter Control */}
      <div className="vet-app-segmented" role="tablist" aria-label="Filtr výjezdů">
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'scheduled'}
          className={`vet-app-segmented-btn ${filter === 'scheduled' ? 'vet-app-segmented-btn-active' : ''}`}
          onClick={() => setFilter('scheduled')}
        >
          Další ({Math.max(0, scheduledStops.length - (nextStop ? 1 : 0))})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'completed'}
          className={`vet-app-segmented-btn ${filter === 'completed' ? 'vet-app-segmented-btn-active' : ''}`}
          onClick={() => setFilter('completed')}
        >
          Dokončené
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          className={`vet-app-segmented-btn ${filter === 'all' ? 'vet-app-segmented-btn-active' : ''}`}
          onClick={() => setFilter('all')}
        >
          Vše ({routeStops.length})
        </button>
      </div>

      {/* Grouped Inset List of Remaining Stops */}
      {filteredStops.length > 0 && (
        <div className="vet-app-list-group">
          {filteredStops.map((ev) => {
            const ctx = renderStopContext(ev);
            return (
              <div key={ev.id} className="vet-app-list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, cursor: 'default' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: '#0b996f' }}>
                      {formatCzDate(ev.startAt)} · {formatCzTime(ev.startAt)}
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 600, marginTop: 2, color: 'var(--vet-text)' }}>
                      {ev.title}
                    </div>
                    {ctx.client && (
                      <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                        {ctx.client.displayName}
                        {ctx.address ? ` · ${ctx.address}` : ''}
                      </div>
                    )}
                  </div>
                  <Badge tone={ev.status === 'completed' ? 'success' : 'neutral'}>
                    {ev.status === 'completed' ? 'Hotovo' : 'Plán'}
                  </Badge>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {ctx.mapsUrl && (
                    <a
                      href={ctx.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="vet-mobile-chip"
                      style={{ textDecoration: 'none', background: '#f4f5f7', boxShadow: 'none' }}
                    >
                      <Navigation size={13} color="#0b996f" />
                      Mapa
                    </a>
                  )}
                  {ctx.phone && (
                    <a
                      href={`tel:${ctx.phone.replace(/\s+/g, '')}`}
                      className="vet-mobile-chip"
                      style={{ textDecoration: 'none', background: '#f4f5f7', boxShadow: 'none' }}
                    >
                      <Phone size={13} color="#0b996f" />
                      Volat
                    </a>
                  )}
                  <button
                    type="button"
                    className="vet-mobile-chip"
                    style={{
                      marginLeft: 'auto',
                      background: '#efeefc',
                      color: '#4539c4',
                      fontWeight: 600,
                      boxShadow: 'none',
                    }}
                    onClick={() => onStartVisit(ev.patientId, ev.clientId)}
                  >
                    <span>Návštěva</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Calendar Note Bottom Sheet */}
      <SlideoutDrawer
        open={noteDrawerOpen}
        onClose={() => setNoteDrawerOpen(false)}
        title="Rychlý výjezd / poznámka"
        width={430}
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => setNoteDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="mobile-quick-note-form" disabled={savingNote || !noteTitle.trim()}>
              {savingNote ? 'Ukládám…' : 'Uložit do trasy'}
            </Button>
          </>
        }
      >
        <form
          id="mobile-quick-note-form"
          onSubmit={handleSaveNote}
          className="vet-app-surface"
          style={{ gap: 14 }}
        >
          <Field label="Klient / stáj">
            <Select
              aria-label="Klient nebo stáj"
              value={noteClientId}
              onChange={(e) => setNoteClientId(e.target.value)}
              searchable
              clearable
            >
              <option value="">Vyberte klienta (volitelné)</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id} data-right={formatClientAddress(c) || c.phone}>
                  {c.displayName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Název výjezdu / poznámky" required>
            <Input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Např. Kontrola stehů – stáj Dvůr"
              required
            />
          </Field>
          <Field label="Poznámka">
            <Textarea
              rows={4}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Nález na místě, instrukce pro kolegu nebo poznámka k příjezdu…"
            />
          </Field>
        </form>
      </SlideoutDrawer>
    </div>
  );
};
