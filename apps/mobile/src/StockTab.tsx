import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  Camera,
  ExternalLink,
  FlaskConical,
  ScanLine,
  Search,
  Sparkles,
  Syringe,
  Trash2,
  Truck,
  Warehouse,
} from 'lucide-react';
import type { Location, Patient, UskvblSpcDetail } from '@vet360/shared-domain';
import { formatCzk } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  SlideoutDrawer,
  Textarea,
} from '@vet360/ui';
import { formatCzDate, getBatchStatus, todayIso } from './helpers.js';
import type { InventoryCategory, MobileBatch } from './types.js';

const STOCK_VIEW_MODE_KEY = 'vet360_mobile_stock_view_mode';

export const StockTab: React.FC<{
  batches: MobileBatch[];
  locations: Location[];
  patients: Patient[];
  prefillDispensePatientId?: string;
  externalSearch?: string;
  onClearExternalSearch?: () => void;
  onOpenAi: () => void;
  onOpenScanner: () => void;
  onOpenPhotoIntake?: () => void;
  onOpenBatch: (batchId: string, openedAt: string, openedShelfLifeDays: number) => Promise<void>;
  onDispenseBatch: (input: {
    batchId: string;
    patientId: string;
    quantity: number;
  }) => Promise<void>;
  onTransferBatch: (input: {
    batchId: string;
    toLocationId: string;
    quantity: number;
    note?: string;
  }) => Promise<void>;
  onWriteOffBatch: (input: {
    batchId: string;
    quantity: number;
    reason: string;
    note?: string;
  }) => Promise<void>;
  onLoadSpc: (preparationId: string) => Promise<UskvblSpcDetail>;
}> = ({
  batches,
  locations,
  patients,
  prefillDispensePatientId,
  externalSearch,
  onClearExternalSearch,
  onOpenAi,
  onOpenScanner,
  onOpenPhotoIntake,
  onOpenBatch,
  onDispenseBatch,
  onTransferBatch,
  onWriteOffBatch,
  onLoadSpc,
}) => {
  const defaultVan = locations.find((l) => l.type === 'mobile_van')?.id ?? 'ALL';
  const [locFilter, setLocFilter] = useState<string>(defaultVan);
  const [catFilter, setCatFilter] = useState<'ALL' | InventoryCategory | 'OPENED'>('ALL');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'normal' | 'detailed'>(() => {
    const raw = localStorage.getItem(STOCK_VIEW_MODE_KEY);
    return raw === 'detailed' ? 'detailed' : 'normal';
  });

  // Action drawers
  const [openDrawerBatch, setOpenDrawerBatch] = useState<MobileBatch | null>(null);
  const [openDays, setOpenDays] = useState('28');

  const [dispenseBatch, setDispenseBatch] = useState<MobileBatch | null>(null);
  const [dispensePatientId, setDispensePatientId] = useState(prefillDispensePatientId ?? patients[0]?.id ?? '');
  const [dispenseQty, setDispenseQty] = useState('1');

  const [transferBatch, setTransferBatch] = useState<MobileBatch | null>(null);
  const [transferToLoc, setTransferToLoc] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferNote, setTransferNote] = useState('');

  const [writeOffBatch, setWriteOffBatch] = useState<MobileBatch | null>(null);
  const [writeOffReason, setWriteOffReason] = useState('Expirovaná šarže – likvidace');
  const [writeOffQty, setWriteOffQty] = useState('1');
  const [writeOffNote, setWriteOffNote] = useState('');

  const [spcBatch, setSpcBatch] = useState<MobileBatch | null>(null);
  const [spcData, setSpcData] = useState<UskvblSpcDetail | null>(null);
  const [spcLoading, setSpcLoading] = useState(false);
  const [spcError, setSpcError] = useState<string | null>(null);

  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (prefillDispensePatientId) {
      setDispensePatientId(prefillDispensePatientId);
    }
  }, [prefillDispensePatientId]);

  useEffect(() => {
    if (externalSearch) {
      setLocFilter('ALL');
      setSearch(externalSearch);
      onClearExternalSearch?.();
    }
  }, [externalSearch, onClearExternalSearch]);

  const toggleViewMode = (mode: 'normal' | 'detailed') => {
    setViewMode(mode);
    localStorage.setItem(STOCK_VIEW_MODE_KEY, mode);
  };

  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const today = todayIso();

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batches.filter((b) => {
      if (locFilter !== 'ALL' && b.locationId !== locFilter) return false;
      if (catFilter === 'OPENED') {
        if (!b.openedAt) return false;
      } else if (catFilter !== 'ALL' && b.itemCategory !== catFilter) {
        return false;
      }
      if (!q) return true;
      return [
        b.medicationName,
        b.activeSubstance ?? '',
        b.batchNumber,
        b.supplierName ?? '',
        ...b.targetSpecies,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [batches, catFilter, locFilter, search]);

  const handleOpenSpc = async (b: MobileBatch) => {
    if (!b.uskvblPreparationId) return;
    setSpcBatch(b);
    setSpcData(null);
    setSpcError(null);
    setSpcLoading(true);
    try {
      const detail = await onLoadSpc(b.uskvblPreparationId);
      setSpcData(detail);
    } catch (err) {
      setSpcError(err instanceof Error ? err.message : 'Nepodařilo se načíst SPC.');
    } finally {
      setSpcLoading(false);
    }
  };

  const submitOpenBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openDrawerBatch) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await onOpenBatch(openDrawerBatch.id, today, Math.max(1, Number(openDays) || 28));
      setOpenDrawerBatch(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Chyba při otevření balení.');
    } finally {
      setActionBusy(false);
    }
  };

  const submitDispense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispenseBatch || !dispensePatientId) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await onDispenseBatch({
        batchId: dispenseBatch.id,
        patientId: dispensePatientId,
        quantity: Number(dispenseQty),
      });
      setDispenseBatch(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Výdej se nezdařil.');
    } finally {
      setActionBusy(false);
    }
  };

  const submitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferBatch || !transferToLoc) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await onTransferBatch({
        batchId: transferBatch.id,
        toLocationId: transferToLoc,
        quantity: Number(transferQty),
        note: transferNote.trim() || undefined,
      });
      setTransferBatch(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Převodka se nezdařila.');
    } finally {
      setActionBusy(false);
    }
  };

  const submitWriteOff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writeOffBatch) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await onWriteOffBatch({
        batchId: writeOffBatch.id,
        quantity: Number(writeOffQty),
        reason: writeOffReason.trim() || 'Odpis / likvidace šarže',
        note: writeOffNote.trim() || undefined,
      });
      setWriteOffBatch(null);
      setWriteOffNote('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Odpis se nezdařil.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Native Large Title + Compact View Switcher */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="vet-app-screen-header">
          <h1 className="vet-app-large-title" style={{ fontSize: 24, lineHeight: 1.2 }}>Auto & sklad</h1>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              className="vet-app-icon-btn"
              style={{ width: 44, height: 44 }}
              aria-label="AI Terénní kopilot"
              title="AI Terénní kopilot"
              onClick={onOpenAi}
            >
              <Sparkles size={18} strokeWidth={2} color="var(--vet-iris)" />
            </button>
            {onOpenPhotoIntake && (
              <button
                type="button"
                className="vet-app-icon-btn"
                style={{ width: 44, height: 44 }}
                aria-label="Vyfotit fakturu / dodací list"
                title="Vyfotit fakturu / dodací list"
                onClick={onOpenPhotoIntake}
              >
                <Camera size={18} strokeWidth={2} color="var(--vet-iris)" />
              </button>
            )}
            <button
              type="button"
              className="vet-app-icon-btn"
              style={{ width: 44, height: 44 }}
              aria-label="Naskenovat šarži"
              title="Naskenovat šarži"
              onClick={onOpenScanner}
            >
              <ScanLine size={18} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="vet-app-segmented" aria-label="Režim zobrazení">
          <button
            type="button"
            className={`vet-app-segmented-btn ${viewMode === 'normal' ? 'vet-app-segmented-btn-active' : ''}`}
            onClick={() => toggleViewMode('normal')}
          >
            Normální
          </button>
          <button
            type="button"
            className={`vet-app-segmented-btn ${viewMode === 'detailed' ? 'vet-app-segmented-btn-active' : ''}`}
            onClick={() => toggleViewMode('detailed')}
          >
            Podrobné
          </button>
        </div>
      </div>

      {/* Location iOS Segmented Control */}
      <div className="vet-app-segmented" role="tablist" aria-label="Výběr skladu">
        {locations.map((loc) => {
          const isVan = loc.type === 'mobile_van';
          const active = locFilter === loc.id;
          const shortLabel = isVan ? 'Auto' : 'Sklad';
          return (
            <button
              key={loc.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`vet-app-segmented-btn ${active ? 'vet-app-segmented-btn-active' : ''}`}
              onClick={() => setLocFilter(loc.id)}
            >
              {isVan ? <Truck size={14} color={active ? '#6358de' : 'currentColor'} /> : <Warehouse size={14} color={active ? '#0b996f' : 'currentColor'} />}
              <span>{shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          role="tab"
          aria-selected={locFilter === 'ALL'}
          className={`vet-app-segmented-btn ${locFilter === 'ALL' ? 'vet-app-segmented-btn-active' : ''}`}
          onClick={() => setLocFilter('ALL')}
        >
          Vše ({batches.length})
        </button>
      </div>

      {/* Borderless Rounded Search Bar */}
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
          placeholder="Hledat léčivo, šarži, druh…"
          style={{ paddingLeft: 42 }}
        />
      </div>

      {/* Category & Opened Filters */}
      <div className="vet-mobile-pill-scroll">
        {[
          { id: 'ALL' as const, label: 'Vše' },
          { id: 'MEDICATION' as const, label: 'Léčiva' },
          { id: 'MATERIAL' as const, label: 'Materiál' },
          { id: 'OTHER' as const, label: 'Ostatní' },
          { id: 'OPENED' as const, label: 'Otevřená balení' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={`vet-mobile-chip ${catFilter === item.id ? 'vet-mobile-chip-active' : ''}`}
            onClick={() => setCatFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Batch Cards */}
      {filteredBatches.length === 0 ? (
        <div className="vet-mobile-card" style={{ textAlign: 'center', color: 'var(--vet-text-muted)' }}>
          Žádné položky v tomto filtru.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filteredBatches.map((b) => {
            const loc = locationMap.get(b.locationId);
            const isVan = loc?.type === 'mobile_van';
            const st = getBatchStatus(b, today);
            const isOpened = Boolean(b.openedAt);

            return (
              <div
                key={b.id}
                className={`vet-mobile-card ${isOpened ? 'vet-catalog-row-opened' : ''}`}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <strong style={{ fontSize: 16, lineHeight: '22px', color: 'var(--vet-text)' }}>
                    {b.medicationName}
                  </strong>
                  <span className={`vet-loc-pill ${isVan ? 'vet-loc-pill-van' : 'vet-loc-pill-warehouse'}`}>
                    {isVan ? <Truck size={13} /> : <Warehouse size={13} />}
                    {loc?.name ?? b.locationId}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    Šarže <strong style={{ color: 'var(--vet-text)' }}>{b.batchNumber}</strong> · Exp.{' '}
                    <span
                      style={{
                        color: st.isExpired ? '#b51d37' : st.isExpiringSoon ? '#b45309' : 'inherit',
                        fontWeight: st.isExpired || st.isExpiringSoon ? 600 : 400,
                      }}
                    >
                      {formatCzDate(b.expirationDate)}
                    </span>
                  </div>
                  <strong
                    className="tabular-nums"
                    style={{
                      fontSize: 16,
                      color: st.isLowStock ? '#b45309' : 'var(--vet-text)',
                    }}
                  >
                    {b.stockQty} {b.unit}
                  </strong>
                </div>

                {/* Status Badges (Blinking Opened Vial + Alerts) */}
                {(isOpened || st.isExpired || st.isLowStock || b.foodProducingAllowed) && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {isOpened && (
                      <span
                        className={`vet-stock-opened-badge ${
                          st.isOpenedExpired ? 'vet-stock-opened-badge-expired' : ''
                        }`}
                      >
                        <span className="vet-stock-opened-dot" aria-hidden="true" />
                        Otevřeno {formatCzDate(b.openedAt)}
                        {st.openedDaysLeft !== null
                          ? st.openedDaysLeft < 0
                            ? ' · po lhůtě!'
                            : ` · zbývá ${st.openedDaysLeft} d`
                          : ''}
                      </span>
                    )}
                    {st.isExpired && <Badge tone="danger">Expirováno</Badge>}
                    {st.isLowStock && <Badge tone="warning">Pod minimem ({b.minStockQty})</Badge>}
                    {b.foodProducingAllowed && <Badge tone="success">Potravinová zvířata</Badge>}
                  </div>
                )}

                {/* Extra Technical Info in Podrobné Mode */}
                {viewMode === 'detailed' && (
                  <div
                    style={{
                      background: '#fafafa',
                      borderRadius: 10,
                      padding: '8px 10px',
                      fontSize: 13,
                      color: 'var(--vet-text-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {b.activeSubstance && (
                      <div>
                        Účinná látka: <span style={{ color: 'var(--vet-text)' }}>{b.activeSubstance}</span>
                      </div>
                    )}
                    {b.targetSpecies.length > 0 && (
                      <div>
                        Cílové druhy: <span style={{ color: 'var(--vet-text)' }}>{b.targetSpecies.join(', ')}</span>
                      </div>
                    )}
                    {b.foodProducingAllowed && (
                      <div>
                        Ochranné lhůty: Maso {b.defaultWithdrawalDaysMeat} d · Mléko{' '}
                        {b.defaultWithdrawalDaysMilk} d · Vejce {b.defaultWithdrawalDaysEggs} d
                      </div>
                    )}
                    {(b.purchasePriceNet !== undefined || b.supplierName) && (
                      <div>
                        {b.supplierName ? `Dodavatel: ${b.supplierName}` : ''}
                        {b.supplierName && b.purchasePriceNet !== undefined ? ' · ' : ''}
                        {b.purchasePriceNet !== undefined ? `Nákup: ${formatCzk(b.purchasePriceNet)} / ${b.unit}` : ''}
                      </div>
                    )}
                  </div>
                )}

                {/* Thumb-Friendly Actions */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 4 }}>
                  <button
                    type="button"
                    className="vet-mobile-chip"
                    disabled={st.isExpired || st.isOpenedExpired || b.stockQty <= 0}
                    style={{
                      background: '#efeefc',
                      color: '#4539c4',
                      fontWeight: 600,
                      boxShadow: 'none',
                      opacity: st.isExpired || st.isOpenedExpired || b.stockQty <= 0 ? 0.45 : 1,
                    }}
                    onClick={() => {
                      setActionError(null);
                      setDispenseQty('1');
                      setDispenseBatch(b);
                    }}
                  >
                    <Syringe size={14} />
                    Vydat
                  </button>

                  {!isOpened && b.itemCategory === 'MEDICATION' && (
                    <button
                      type="button"
                      className="vet-mobile-chip"
                      style={{ background: '#f4f5f7', boxShadow: 'none' }}
                      onClick={() => {
                        setActionError(null);
                        setOpenDays(String(b.openedShelfLifeDays ?? 28));
                        setOpenDrawerBatch(b);
                      }}
                    >
                      <FlaskConical size={14} />
                      Otevřít
                    </button>
                  )}

                  {locations.length > 1 && b.stockQty > 0 && (
                    <button
                      type="button"
                      className="vet-mobile-chip"
                      style={{ background: '#f4f5f7', boxShadow: 'none' }}
                      onClick={() => {
                        const target = locations.find((l) => l.id !== b.locationId)?.id ?? '';
                        setActionError(null);
                        setTransferToLoc(target);
                        setTransferQty('1');
                        setTransferNote('');
                        setTransferBatch(b);
                      }}
                    >
                      <ArrowRightLeft size={14} />
                      Převod
                    </button>
                  )}

                  {b.uskvblPreparationId && (
                    <button
                      type="button"
                      className="vet-mobile-chip"
                      style={{ background: '#f4f5f7', boxShadow: 'none' }}
                      onClick={() => handleOpenSpc(b)}
                    >
                      <BookOpen size={14} />
                      Leták / SPC
                    </button>
                  )}

                  {b.stockQty > 0 && (
                    <button
                      type="button"
                      className="vet-mobile-chip"
                      style={{ background: '#fff1f2', color: '#b51d37', boxShadow: 'none' }}
                      onClick={() => {
                        setActionError(null);
                        setWriteOffQty(String(b.stockQty));
                        setWriteOffReason(
                          st.isExpired ? 'Expirovaná šarže – likvidace' : 'Poškozené nebo znehodnocené balení'
                        );
                        setWriteOffNote('');
                        setWriteOffBatch(b);
                      }}
                    >
                      <Trash2 size={14} />
                      Odpis
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Open Vial Drawer */}
      <SlideoutDrawer
        open={Boolean(openDrawerBatch)}
        onClose={() => setOpenDrawerBatch(null)}
        title="Otevřít lahvičku / balení"
        subtitle={openDrawerBatch ? `${openDrawerBatch.medicationName} · ${openDrawerBatch.batchNumber}` : undefined}
        width={440}
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => setOpenDrawerBatch(null)}>
              Zrušit
            </Button>
            <Button type="submit" form="mobile-open-vial-form" disabled={actionBusy}>
              {actionBusy ? 'Ukládám…' : 'Potvrdit otevření'}
            </Button>
          </>
        }
      >
        <form id="mobile-open-vial-form" onSubmit={submitOpenBatch} className="vet-app-surface" style={{ gap: 14 }}>
          <Field label="Použitelnost po otevření (dnů)" required>
            <Input
              type="number"
              min="1"
              max="365"
              value={openDays}
              onChange={(e) => setOpenDays(e.target.value)}
              required
            />
          </Field>
          {actionError && <Badge tone="danger">{actionError}</Badge>}
        </form>
      </SlideoutDrawer>

      {/* Dispense Drawer */}
      <SlideoutDrawer
        open={Boolean(dispenseBatch)}
        onClose={() => setDispenseBatch(null)}
        title="Výdej ze skladu"
        subtitle={dispenseBatch ? `${dispenseBatch.medicationName} · skladem ${dispenseBatch.stockQty} ${dispenseBatch.unit}` : undefined}
        width={430}
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => setDispenseBatch(null)}>
              Zrušit
            </Button>
            <Button type="submit" form="mobile-dispense-form" disabled={actionBusy || !dispensePatientId}>
              {actionBusy ? 'Vydávám…' : 'Potvrdit výdej'}
            </Button>
          </>
        }
      >
        <form id="mobile-dispense-form" onSubmit={submitDispense} className="vet-app-surface" style={{ gap: 14 }}>
          <Field label="Pacient" required>
            <Select
              aria-label="Vybrat pacienta"
              value={dispensePatientId}
              onChange={(e) => setDispensePatientId(e.target.value)}
              searchable
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id} data-right={p.uid}>
                  {p.name} ({p.speciesName})
                </option>
              ))}
            </Select>
          </Field>
          <Field label={`Množství (${dispenseBatch?.unit ?? 'ks'})`} required>
            <Input
              type="number"
              step="any"
              min="0.1"
              inputMode="decimal"
              max={dispenseBatch?.stockQty}
              value={dispenseQty}
              onChange={(e) => setDispenseQty(e.target.value)}
              required
            />
          </Field>
          {actionError && (
            <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '8px 12px', whiteSpace: 'normal' }}>
              {actionError}
            </div>
          )}
        </form>
      </SlideoutDrawer>

      {/* Transfer Drawer */}
      <SlideoutDrawer
        open={Boolean(transferBatch)}
        onClose={() => setTransferBatch(null)}
        title="Převodka mezi sklady"
        subtitle={transferBatch ? `${transferBatch.medicationName} · ${transferBatch.batchNumber}` : undefined}
        width={430}
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => setTransferBatch(null)}>
              Zrušit
            </Button>
            <Button type="submit" form="mobile-transfer-form" disabled={actionBusy || !transferToLoc}>
              {actionBusy ? 'Převádím…' : 'Potvrdit převodku'}
            </Button>
          </>
        }
      >
        <form id="mobile-transfer-form" onSubmit={submitTransfer} className="vet-app-surface" style={{ gap: 14 }}>
          <Field label="Cílový sklad / auto" required>
            <Select
              aria-label="Cílový sklad nebo auto"
              value={transferToLoc}
              onChange={(e) => setTransferToLoc(e.target.value)}
            >
              {locations
                .filter((l) => l.id !== transferBatch?.locationId)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={`Množství (${transferBatch?.unit ?? 'ks'})`} required>
            <Input
              type="number"
              step="any"
              min="0.1"
              inputMode="decimal"
              max={transferBatch?.stockQty}
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              required
            />
          </Field>
          <Field label="Poznámka k převodce">
            <Textarea
              rows={2}
              value={transferNote}
              onChange={(e) => setTransferNote(e.target.value)}
              placeholder="Doplnění auta před výjezdem…"
            />
          </Field>
          {actionError && (
            <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '8px 12px', whiteSpace: 'normal' }}>
              {actionError}
            </div>
          )}
        </form>
      </SlideoutDrawer>

      {/* Write-off Drawer */}
      <SlideoutDrawer
        open={Boolean(writeOffBatch)}
        onClose={() => setWriteOffBatch(null)}
        title="Odpis / likvidace"
        subtitle={writeOffBatch ? `${writeOffBatch.medicationName} · ${writeOffBatch.batchNumber}` : undefined}
        width={430}
        footer={
          <>
            <Button variant="ghost" type="button" onClick={() => setWriteOffBatch(null)}>
              Zrušit
            </Button>
            <Button variant="danger" type="submit" form="mobile-writeoff-form" disabled={actionBusy}>
              {actionBusy ? 'Odepisuji…' : 'Potvrdit odpis'}
            </Button>
          </>
        }
      >
        <form id="mobile-writeoff-form" onSubmit={submitWriteOff} className="vet-app-surface" style={{ gap: 14 }}>
          <Field label="Důvod odpisu / likvidace" required>
            <Input
              value={writeOffReason}
              onChange={(e) => setWriteOffReason(e.target.value)}
              required
            />
          </Field>
          <Field label={`Množství (${writeOffBatch?.unit ?? 'ks'})`} required>
            <div style={{ display: 'flex', gap: 8 }}>
              <Input
                type="number"
                step="any"
                min="0.1"
                inputMode="decimal"
                max={writeOffBatch?.stockQty}
                value={writeOffQty}
                onChange={(e) => setWriteOffQty(e.target.value)}
                required
              />
              {writeOffBatch && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setWriteOffQty(String(writeOffBatch.stockQty))}
                >
                  Celé množství
                </Button>
              )}
            </div>
          </Field>
          <Field label="Poznámka (zápis do auditní stopy)">
            <Textarea
              rows={3}
              value={writeOffNote}
              onChange={(e) => setWriteOffNote(e.target.value)}
              placeholder="Detail likvidace, číslo protokolu nebo důvod ztráty…"
            />
          </Field>
          {actionError && (
            <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '8px 12px', whiteSpace: 'normal' }}>
              {actionError}
            </div>
          )}
        </form>
      </SlideoutDrawer>

      {/* USKVBL SPC / Package Leaflet Drawer */}
      <SlideoutDrawer
        open={Boolean(spcBatch)}
        onClose={() => setSpcBatch(null)}
        title={spcBatch ? `Příbalový leták / SPC · ${spcBatch.medicationName}` : 'SPC'}
        subtitle={spcBatch?.activeSubstance}
        width={430}
      >
        {spcLoading && <div style={{ color: 'var(--vet-text-muted)' }}>Načítám SPC z registru ÚSKVBL…</div>}
        {spcError && (
          <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '10px 14px', whiteSpace: 'normal' }}>
            {spcError}
          </div>
        )}
        {spcData && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="vet-app-surface" style={{ gap: 6 }}>
              {spcData.registrationNumber && (
                <div style={{ fontSize: 13.5 }}>
                  Reg. číslo: <strong>{spcData.registrationNumber}</strong>
                </div>
              )}
              {spcData.targetSpecies.length > 0 && (
                <div style={{ fontSize: 13.5 }}>
                  Cílové druhy: <strong>{spcData.targetSpecies.join(', ')}</strong>
                </div>
              )}
              {spcData.substances.length > 0 && (
                <div style={{ fontSize: 13.5 }}>
                  Složení: <strong>{spcData.substances.join(', ')}</strong>
                </div>
              )}
              {spcData.spcUrl && (
                <a
                  href={spcData.spcUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vet-mobile-chip"
                  style={{
                    width: 'fit-content',
                    textDecoration: 'none',
                    marginTop: 4,
                    background: '#efeefc',
                    color: '#4539c4',
                    fontWeight: 600,
                    boxShadow: 'none',
                  }}
                >
                  <ExternalLink size={14} />
                  Otevřít originální dokument ÚSKVBL
                </a>
              )}
            </div>

            {spcData.spcNote && (
              <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>{spcData.spcNote}</div>
            )}

            {spcData.sections.map((sec) => (
              <div key={sec.key} className="vet-mobile-card" style={{ gap: 6 }}>
                <strong style={{ fontSize: 14.5, color: '#4539c4' }}>{sec.title}</strong>
                <div style={{ fontSize: 13.5, lineHeight: '20px', whiteSpace: 'pre-wrap' }}>
                  {sec.content}
                </div>
              </div>
            ))}
          </div>
        )}
      </SlideoutDrawer>
    </div>
  );
};
