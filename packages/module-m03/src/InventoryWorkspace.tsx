import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Location, Patient } from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  Field,
  formatDateCz,
  formatPluralCz,
  formatUnitQtyCz,
  Input,
  PageHeader,
  Select,
  SlideoutDrawer,
  Switch,
  TableToolbar,
  UnderlineTabs,
  type AutocompleteOption,
  type createApiClient,
} from '@vet360/ui';
import { getOpenedVialExpiry } from './rules.js';
import type { MedicationBatch, MedicationLedgerEntry } from './types.js';

export const InventoryWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  patients: Patient[];
}> = ({ api, patients }) => {
  const [batches, setBatches] = useState<MedicationBatch[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [ledger, setLedger] = useState<MedicationLedgerEntry[]>([]);
  const [subTab, setSubTab] = useState<'stock' | 'ledger'>('stock');
  const [filterLocation, setFilterLocation] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [receiveOpen, setReceiveOpen] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [medName, setMedName] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [expDate, setExpDate] = useState('2027-06-30');
  const [qty, setQty] = useState('100');
  const [unit, setUnit] = useState('ml');
  const [locationId, setLocationId] = useState('loc_home');
  const [foodAllowed, setFoodAllowed] = useState(true);

  const loadAll = useCallback(async () => {
    const [bRes, lRes, ledRes] = await Promise.all([
      api.get<{ batches: MedicationBatch[] }>('/api/v1/m03/batches'),
      api.get<{ locations: Location[] }>('/api/v1/locations'),
      api.get<{ ledger: MedicationLedgerEntry[] }>('/api/v1/m03/ledger'),
    ]);
    setBatches(bRes.batches);
    setLocations(lRes.locations);
    setLedger(ledRes.ledger);
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const locMap = new Map(locations.map((l) => [l.id, l.name]));
  const patMap = new Map(patients.map((p) => [p.id, p.name]));
  const today = new Date().toISOString().slice(0, 10);

  const visibleBatches = batches.filter((b) => {
    if (filterLocation !== 'ALL' && b.locationId !== filterLocation) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      b.medicationName.toLowerCase().includes(q) ||
      b.batchNumber.toLowerCase().includes(q)
    );
  });

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    await api.post('/api/v1/m03/batches', {
      locationId,
      medicationName: medName,
      batchNumber: batchNo,
      expirationDate: expDate,
      stockQty: Number(qty),
      unit,
      foodProducingAllowed: foodAllowed,
    });
    setNotice(`Naskladněna šarže ${batchNo} (${medName}).`);
    setMedName('');
    setBatchNo('');
    setReceiveOpen(false);
    await loadAll();
  };

  const handleTransferToVan = async (batch: MedicationBatch) => {
    setErrMsg(null);
    try {
      const moveQty = Math.min(batch.stockQty, 10);
      await api.post('/api/v1/m03/transfer', {
        batchId: batch.id,
        toLocationId: 'loc_van',
        quantity: moveQty,
      });
      setNotice(`Přesunuto ${moveQty} ${batch.unit} do Auta 1.`);
      await loadAll();
    } catch (e: any) {
      setErrMsg(e?.message ?? 'Převodka se nezdařila.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Sklad léčiv & Auto"
        count={batches.length}
        subtitle="Evidence šarží, hlídání expirace otevřených lékovnic (28 dní) a zákonná 5letá léková kniha."
        actions={
          <Button onClick={() => setReceiveOpen(true)}>
            <Plus size={16} /> Příjem šarže
          </Button>
        }
      />

      {notice && (
        <div style={{ marginBottom: 16 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-success)' }}>{notice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}
      {errMsg && (
        <div style={{ marginBottom: 16 }}>
          <span className="vet-badge vet-badge-danger" style={{ padding: '10px 14px' }}>
            {errMsg}
          </span>
        </div>
      )}

      <UnderlineTabs
        activeId={subTab}
        onChange={(id) => setSubTab(id as any)}
        tabs={[
          { id: 'stock', label: 'Hlavní sklad & Auto', count: batches.length },
          { id: 'ledger', label: 'Léková kniha (5 let)', count: ledger.length },
        ]}
      />

      {subTab === 'stock' && (
        <>
          <TableToolbar
            countText={`Zobrazeno: ${formatPluralCz(visibleBatches.length, 'šarže', 'šarže', 'šarží')}`}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Hledat přípravek nebo šarži…"
            right={
              <Select
                aria-label="Filtrovat podle lokace skladu"
                className="vet-filter-select"
                value={filterLocation}
                onChange={(e) => setFilterLocation(e.target.value)}
              >
                <option value="ALL">Všechny sklady</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            }
          />
          <DataTable
            rows={visibleBatches}
            rowKey={(b) => b.id}
            columns={[
              {
                key: 'med',
                header: 'Přípravek & Šarže',
                render: (b) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{b.medicationName}</div>
                    <div className="tabular-nums" style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      Šarže: {b.batchNumber} · {locMap.get(b.locationId) ?? b.locationId}
                    </div>
                  </div>
                ),
              },
              {
                key: 'qty',
                header: 'Skladem',
                numeric: true,
                render: (b) => (
                  <span style={{ color: b.stockQty <= b.minStockQty ? 'var(--vet-warning)' : undefined, fontWeight: 600 }}>
                    {formatUnitQtyCz(b.stockQty, b.unit)}
                  </span>
                ),
              },
              {
                key: 'exp',
                header: 'Expirace / Otevřeno',
                numeric: true,
                render: (b) => {
                  const openedExp = getOpenedVialExpiry(b);
                  const expired =
                    b.expirationDate < today || (openedExp !== undefined && openedExp < today);
                  return (
                    <Badge tone={expired ? 'danger' : 'success'}>
                      {expired
                        ? `PROŠLÉ (${formatDateCz(openedExp ?? b.expirationDate)})`
                        : `Do ${formatDateCz(b.expirationDate)}`}
                    </Badge>
                  );
                },
              },
              {
                key: 'food',
                header: 'Režim potravinoví pacienti',
                render: (b) =>
                  b.foodProducingAllowed ? (
                    <Badge tone="info">
                      {b.defaultWithdrawalDaysMeat > 0
                        ? `Povoleno · maso ${b.defaultWithdrawalDaysMeat} dní`
                        : 'Povoleno · bez lhůty'}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">Pouze nepotravinová</Badge>
                  ),
              },
              {
                key: 'action',
                header: 'Převodka',
                render: (b) =>
                  b.locationId !== 'loc_van' && b.stockQty > 0 ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTransferToVan(b)}
                    >
                      Převést do Auta
                    </Button>
                  ) : (
                    '—'
                  ),
              },
            ]}
          />
        </>
      )}

      {subTab === 'ledger' && (
        <DataTable
          rows={ledger}
          rowKey={(r) => r.id}
          emptyText="Zatím žádné výdeje léčiv v lékové knize."
          columns={[
            { key: 'date', header: 'Datum', numeric: true, render: (r) => formatDateCz(r.recordedAt) },
            { key: 'pat', header: 'Pacient', render: (r) => patMap.get(r.patientId) ?? r.patientId },
            {
              key: 'med',
              header: 'Léčivo / Šarže',
              render: (r) => (
                <span>
                  <strong>{r.medicationName}</strong> ({r.batchNumber})
                </span>
              ),
            },
            { key: 'qty', header: 'Množství', numeric: true, render: (r) => `${r.quantity} ${r.unit}` },
            {
              key: 'wd',
              header: 'Konec ochranné lhůty',
              numeric: true,
              render: (r) =>
                r.withdrawalEndMeat ? (
                  <Badge tone="warning">Maso do {formatDateCz(r.withdrawalEndMeat)}</Badge>
                ) : (
                  <Badge tone="neutral">Bez ochranné lhůty</Badge>
                ),
            },
          ]}
        />
      )}

      <SlideoutDrawer
        open={receiveOpen}
        title="Příjem šarže"
        width={480}
        onClose={() => setReceiveOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setReceiveOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m03-receive-form">
              Uložit
            </Button>
          </>
        }
      >
        <form
          id="m03-receive-form"
          onSubmit={handleReceive}
          style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          <Field label="Přípravek" required>
            <AutocompleteInput
              listKey="m03-medicines"
              value={medName}
              onChange={setMedName}
              loadOptions={async (q): Promise<AutocompleteOption[]> => {
                try {
                  const res = await api.get<{ preparations: any[] }>(
                    `/api/v1/uskvbl/search?q=${encodeURIComponent(q)}`
                  );
                  return (res.preparations ?? []).slice(0, 15).map((p) => ({
                    value: p.name,
                    label: p.name,
                    subtitle: p.substances?.length ? p.substances.join(', ') : undefined,
                    badge: p.registrationNumber ?? undefined,
                  }));
                } catch {
                  return [];
                }
              }}
              placeholder="Hledat v ÚSKVBL (např. Buscopan, Melox)…"
              required
            />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Field label="Šarže" required>
              <Input
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                placeholder="26A02"
                required
              />
            </Field>
            <Field label="Expirace" required>
              <DatePicker value={expDate} onChange={setExpDate} required />
            </Field>
          </div>
          <Field label="Množství" required>
            <div className="vet-input-group">
              <Input
                type="number"
                step="0.1"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
              />
              <Select
                allowCreate
                listKey="m03-stock-units"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              >
                <option value="ml">ml</option>
                <option value="ks">ks</option>
                <option value="bal">bal</option>
                <option value="tbl">tbl</option>
                <option value="g">g</option>
                <option value="dávka">dávka</option>
              </Select>
            </div>
          </Field>
          <Field label="Sklad">
            <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Potravinoví pacienti</div>
            <Switch
              checked={foodAllowed}
              onChange={setFoodAllowed}
              label={foodAllowed ? 'Povoleno pro potravinová' : 'Pouze nepotravinová'}
            />
          </div>
        </form>
      </SlideoutDrawer>
    </div>
  );
};
