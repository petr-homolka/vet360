import React, { useCallback, useEffect, useState } from 'react';
import type { Location, Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  Select,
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
  const [filterLocation, setFilterLocation] = useState<string>('ALL');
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

  const visibleBatches =
    filterLocation === 'ALL'
      ? batches
      : batches.filter((b) => b.locationId === filterLocation);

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {notice && (
        <div className="vet-badge vet-badge-success" style={{ borderRadius: 10, padding: 10 }}>
          {notice}
        </div>
      )}
      {errMsg && (
        <div className="vet-badge vet-badge-danger" style={{ borderRadius: 10, padding: 10 }}>
          {errMsg}
        </div>
      )}

      <Card
        title="Stav šarží podle lokace (Hlavní sklad vs. Auto)"
        action={
          <Select
            value={filterLocation}
            onChange={(e) => setFilterLocation(e.target.value)}
            style={{ width: 240 }}
          >
            <option value="ALL">Všechny sklady</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        }
      >
        <DataTable
          rows={visibleBatches}
          rowKey={(b) => b.id}
          columns={[
            {
              key: 'med',
              header: 'Přípravek & Šarže',
              render: (b) => (
                <div>
                  <strong>{b.medicationName}</strong>
                  <div className="tabular-nums" style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>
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
                <span style={{ color: b.stockQty <= b.minStockQty ? 'var(--vet-warning)' : undefined }}>
                  {b.stockQty} {b.unit}
                </span>
              ),
            },
            {
              key: 'exp',
              header: 'Expirace / Otevřeno',
              numeric: true,
              render: (b) => {
                const openedExp = getOpenedVialExpiry(b);
                const expired = b.expirationDate < today || (openedExp !== undefined && openedExp < today);
                return (
                  <Badge tone={expired ? 'danger' : 'success'}>
                    {expired ? `PROŠLÉ (${openedExp ?? b.expirationDate})` : `Exp. ${b.expirationDate}`}
                  </Badge>
                );
              },
            },
            {
              key: 'food',
              header: 'Potravinová',
              render: (b) =>
                b.foodProducingAllowed ? (
                  <Badge tone="info">Povoleno (M:{b.defaultWithdrawalDaysMeat}d)</Badge>
                ) : (
                  <Badge tone="neutral">Nepotravinová</Badge>
                ),
            },
            {
              key: 'action',
              header: 'Převodka',
              render: (b) =>
                b.locationId !== 'loc_van' && b.stockQty > 0 ? (
                  <Button
                    variant="secondary"
                    style={{ height: 32 }}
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
      </Card>

      <Card title="Příjem nové šarže na sklad">
        <form onSubmit={handleReceive} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
          <Field label="Název přípravku">
            <Input value={medName} onChange={(e) => setMedName(e.target.value)} required />
          </Field>
          <Field label="Číslo šarže">
            <Input value={batchNo} onChange={(e) => setBatchNo(e.target.value)} required />
          </Field>
          <Field label="Expirace">
            <Input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} required />
          </Field>
          <Field label="Množství">
            <Input type="number" step="0.1" value={qty} onChange={(e) => setQty(e.target.value)} required />
          </Field>
          <Field label="Jednotka">
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} required />
          </Field>
          <Field label="Lokace">
            <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, height: 42 }}>
            <input type="checkbox" checked={foodAllowed} onChange={(e) => setFoodAllowed(e.target.checked)} />
            Pro potravinová
          </label>
          <Button type="submit">Naskladnit</Button>
        </form>
      </Card>

      <Card title="Zákonná léková kniha (5letá archivace výdejů a lhůt)">
        <DataTable
          rows={ledger}
          rowKey={(r) => r.id}
          columns={[
            { key: 'date', header: 'Datum', numeric: true, render: (r) => r.recordedAt.slice(0, 10) },
            { key: 'pat', header: 'Pacient', render: (r) => patMap.get(r.patientId) ?? r.patientId },
            { key: 'med', header: 'Léčivo / Šarže', render: (r) => `${r.medicationName} (${r.batchNumber})` },
            { key: 'qty', header: 'Množství', numeric: true, render: (r) => `${r.quantity} ${r.unit}` },
            {
              key: 'wd',
              header: 'Konec ochranné lhůty',
              numeric: true,
              render: (r) =>
                r.withdrawalEndMeat ? (
                  <Badge tone="warning">Maso do {r.withdrawalEndMeat}</Badge>
                ) : (
                  'Bez lhůty'
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
};
