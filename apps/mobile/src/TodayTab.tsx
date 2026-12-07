import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  Stethoscope,
} from 'lucide-react';
import type { CalendarEvent, Client, Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Field,
  formatCalendarLayer,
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
    const items = calendar
      .filter((ev) => ev.status !== 'alert' && ev.layer !== 'inventory_expiry' && ev.layer !== 'legislation')
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
    return items;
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top 3 KPI Strip */}
      <div className="vet-mobile-kpi-grid">
        <div className="vet-mobile-kpi-item">
          <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>Výjezdy</span>
          <strong className="tabular-nums" style={{ fontSize: 20, lineHeight: '26px', color: 'var(--vet-text)' }}>
            {scheduledStops.length}
          </strong>
        </div>

        <button
          type="button"
          className="vet-mobile-kpi-item vet-mobile-kpi-clickable"
          onClick={onOpenStock}
        >
          <span style={{ fontSize: 12, color: 'var(--vet-text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
            {openedVanCount > 0 && <span className="vet-stock-opened-dot" aria-hidden="true" />}
            Otevřeno v Autě
          </span>
          <strong
            className="tabular-nums"
            style={{ fontSize: 20, lineHeight: '26px', color: openedVanCount > 0 ? '#92400e' : 'var(--vet-text)' }}
          >
            {openedVanCount}
          </strong>
        </button>

        <button
          type="button"
          className="vet-mobile-kpi-item vet-mobile-kpi-clickable"
          onClick={onOpenAlerts}
        >
          <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>Hlídání</span>
          <strong
            className="tabular-nums"
            style={{ fontSize: 20, lineHeight: '26px', color: alertsCount > 0 ? '#b51d37' : 'var(--vet-brand-green)' }}
          >
            {alertsCount}
          </strong>
        </button>
      </div>

      {/* Hero Next Stop Card */}
      {nextStop && heroCtx ? (
        <section className="vet-mobile-hero" aria-label="Další výjezd na trase">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.03em',
                textTransform: 'uppercase',
                color: '#056b4c',
                background: '#e8fedf',
                padding: '3px 9px',
                borderRadius: 999,
              }}
            >
              Další zastávka · {formatCzDate(nextStop.startAt)} {formatCzTime(nextStop.startAt)}
            </span>
            {nextStop.priority && (
              <Badge tone={nextStop.priority === 'urgent' ? 'danger' : nextStop.priority === 'today' ? 'warning' : 'neutral'}>
                {formatPriority(nextStop.priority)}
              </Badge>
            )}
          </div>

          <div>
            <h2 style={{ margin: 0, fontSize: 19, lineHeight: '24px', fontWeight: 600, color: 'var(--vet-text)' }}>
              {nextStop.title}
            </h2>
            {heroCtx.client && (
              <div style={{ marginTop: 4, fontSize: 15, fontWeight: 500, color: 'var(--vet-text)' }}>
                {heroCtx.client.displayName}
              </div>
            )}
            {heroCtx.address && (
              <div style={{ marginTop: 3, fontSize: 13.5, color: 'var(--vet-text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <MapPin size={14} style={{ flexShrink: 0 }} />
                <span>{heroCtx.address}</span>
              </div>
            )}
            {heroCtx.patient && (
              <div
                style={{
                  marginTop: 8,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 10,
                  background: '#fafafa',
                  border: '1px solid var(--vet-border)',
                  fontSize: 13.5,
                  fontWeight: 500,
                }}
              >
                <SpeciesIcon category={heroCtx.patient.category} size={15} />
                <span>
                  {heroCtx.patient.name} ({heroCtx.patient.speciesName})
                </span>
                <span className="tabular-nums" style={{ color: 'var(--vet-text-muted)', fontSize: 12 }}>
                  {heroCtx.patient.uid}
                </span>
              </div>
            )}
          </div>

          {heroCtx.patient && heroCtx.patient.clinicalAlerts.length > 0 && (
            <div
              style={{
                background: '#fff1f2',
                border: '1px solid #fecdd3',
                borderRadius: 12,
                padding: '8px 12px',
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

          {/* 4-button one-handed action bar */}
          <div className="vet-mobile-action-row">
            {heroCtx.mapsUrl ? (
              <a
                href={heroCtx.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="vet-mobile-action-btn"
              >
                <Navigation size={16} color="#0b996f" />
                <span>Navigovat</span>
              </a>
            ) : (
              <span className="vet-mobile-action-btn" style={{ opacity: 0.45, cursor: 'default' }}>
                <Navigation size={16} />
                <span>Bez GPS</span>
              </span>
            )}

            {heroCtx.phone ? (
              <a href={`tel:${heroCtx.phone.replace(/\s+/g, '')}`} className="vet-mobile-action-btn">
                <Phone size={16} color="#0b996f" />
                <span>Volat</span>
              </a>
            ) : (
              <span className="vet-mobile-action-btn" style={{ opacity: 0.45, cursor: 'default' }}>
                <Phone size={16} />
                <span>Bez tel.</span>
              </span>
            )}

            {heroCtx.waHref ? (
              <a
                href={heroCtx.waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="vet-mobile-action-btn"
              >
                <MessageCircle size={16} color="#0b996f" />
                <span>WhatsApp</span>
              </a>
            ) : (
              <span className="vet-mobile-action-btn" style={{ opacity: 0.45, cursor: 'default' }}>
                <MessageCircle size={16} />
                <span>WhatsApp</span>
              </span>
            )}

            <button
              type="button"
              className={`vet-mobile-action-btn ${delayOpen ? 'vet-mobile-action-btn-active' : ''}`}
              onClick={() => setDelayOpen((v) => !v)}
            >
              <Clock size={16} color="#6358de" />
              <span>Zpoždění</span>
            </button>
          </div>

          {delayOpen && (heroCtx.phone || heroCtx.waHref) && (
            <div
              style={{
                background: '#efeefc',
                borderRadius: 12,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 600, color: '#4539c4' }}>
                Rychlá zpráva majiteli o zpoždění:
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

          <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
            <Button
              style={{ flex: 1, minHeight: 44 }}
              onClick={() => onStartVisit(heroCtx.patient?.id, nextStop.clientId)}
            >
              <Stethoscope size={16} />
              Zahájit návštěvu
            </Button>
            <Button
              variant="secondary"
              style={{ minHeight: 44 }}
              disabled={completingId === nextStop.id}
              onClick={() => handleComplete(nextStop.id)}
            >
              <Check size={16} />
              Hotovo
            </Button>
          </div>
        </section>
      ) : (
        <div className="vet-mobile-card" style={{ alignItems: 'center', textAlign: 'center', padding: 20 }}>
          <strong style={{ fontSize: 16 }}>Žádný naplánovaný výjezd</strong>
          <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
            Můžete zahájit novou návštěvu nebo zapsat poznámku do kalendáře.
          </span>
          <Button onClick={() => onStartVisit()}>
            <Stethoscope size={16} />
            Nová návštěva v terénu
          </Button>
        </div>
      )}

      {/* Filter Header + Add Note Action */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div
          className="vet-mobile-pill-scroll"
          role="tablist"
          aria-label="Filtr výjezdů"
          style={{ flex: 1, minWidth: 0 }}
        >
          <button
            type="button"
            className={`vet-mobile-chip ${filter === 'scheduled' ? 'vet-mobile-chip-active' : ''}`}
            onClick={() => setFilter('scheduled')}
            style={{ padding: '6px 10px', fontSize: 13 }}
          >
            Další ({Math.max(0, scheduledStops.length - (nextStop ? 1 : 0))})
          </button>
          <button
            type="button"
            className={`vet-mobile-chip ${filter === 'completed' ? 'vet-mobile-chip-active' : ''}`}
            onClick={() => setFilter('completed')}
            style={{ padding: '6px 10px', fontSize: 13 }}
          >
            Dokončené
          </button>
          <button
            type="button"
            className={`vet-mobile-chip ${filter === 'all' ? 'vet-mobile-chip-active' : ''}`}
            onClick={() => setFilter('all')}
            style={{ padding: '6px 10px', fontSize: 13 }}
          >
            Vše ({routeStops.length})
          </button>
        </div>

        <Button
          variant="secondary"
          size="sm"
          style={{ flexShrink: 0, minHeight: 36, padding: '6px 10px', fontSize: 13 }}
          onClick={() => setNoteDrawerOpen(true)}
        >
          <Plus size={14} />
          Výjezd
        </Button>
      </div>

      {/* Remaining Stops List */}
      {filteredStops.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filteredStops.map((ev) => {
            const ctx = renderStopContext(ev);
            return (
              <div key={ev.id} className="vet-mobile-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--vet-text-muted)' }}>
                      {formatCzDate(ev.startAt)} {formatCzTime(ev.startAt)} · {formatCalendarLayer(ev.layer)}
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 600, marginTop: 2 }}>{ev.title}</div>
                    {ctx.client && (
                      <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                        {ctx.client.displayName}
                        {ctx.address ? ` · ${ctx.address}` : ''}
                      </div>
                    )}
                  </div>
                  <Badge tone={ev.status === 'completed' ? 'success' : 'neutral'}>
                    {ev.status === 'completed' ? 'Hotovo' : 'Plánováno'}
                  </Badge>
                </div>

                {ev.description && (
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>{ev.description}</div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {ctx.mapsUrl && (
                    <a
                      href={ctx.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="vet-mobile-chip"
                      style={{ textDecoration: 'none' }}
                    >
                      <Navigation size={14} />
                      Navigovat
                    </a>
                  )}
                  {ctx.phone && (
                    <a
                      href={`tel:${ctx.phone.replace(/\s+/g, '')}`}
                      className="vet-mobile-chip"
                      style={{ textDecoration: 'none' }}
                    >
                      <Phone size={14} />
                      Volat
                    </a>
                  )}
                  <button
                    type="button"
                    className="vet-mobile-chip vet-mobile-chip-active"
                    onClick={() => onStartVisit(ev.patientId, ev.clientId)}
                  >
                    <Stethoscope size={14} />
                    Návštěva
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Calendar Note Drawer */}
      <SlideoutDrawer
        open={noteDrawerOpen}
        onClose={() => setNoteDrawerOpen(false)}
        title="Rychlý výjezd / poznámka"
        subtitle="Uloží se online nebo do offline fronty"
        width={480}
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
          style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          <Field label="Klient / stáj">
            <Select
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
          <Field label="Terénní poznámka (s diktováním)">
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
