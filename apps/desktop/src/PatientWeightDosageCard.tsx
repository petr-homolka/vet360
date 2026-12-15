import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator, Plus, Scale, Trash2 } from 'lucide-react';
import {
  calculateVetDosage,
  VET_DRUG_DOSAGE_PRESETS,
} from '@vet360/module-m01';
import { Badge, Button, Field, Input, Select } from '@vet360/ui';

export interface PatientWeightEntry {
  id: string;
  patientId: string;
  weightKg: number;
  measuredAt: string;
  note?: string;
}

export const PatientWeightDosageCard: React.FC<{
  weights: PatientWeightEntry[];
  loading: boolean;
  onAddWeight: (weightKg: number, note?: string) => Promise<void>;
  onDeleteWeight: (id: string) => Promise<void>;
}> = ({ weights, loading, onAddWeight, onDeleteWeight }) => {
  const latestWeight = weights.length > 0 ? weights[weights.length - 1].weightKg : 20;

  const [newWeightKg, setNewWeightKg] = useState('');
  const [newWeightNote, setNewWeightNote] = useState('');
  const [savingWeight, setSavingWeight] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);

  const [presetId, setPresetId] = useState(VET_DRUG_DOSAGE_PRESETS[0].id);
  const [calcWeightKg, setCalcWeightKg] = useState(String(latestWeight));
  const [doseMgKg, setDoseMgKg] = useState(String(VET_DRUG_DOSAGE_PRESETS[0].defaultDoseMgPerKg));
  const [concMgUnit, setConcMgUnit] = useState(
    String(VET_DRUG_DOSAGE_PRESETS[0].concentrationMgPerUnit)
  );
  const [unitLabel, setUnitLabel] = useState<string>(VET_DRUG_DOSAGE_PRESETS[0].unitLabel);

  useEffect(() => {
    setCalcWeightKg(String(latestWeight));
    setWeightError(null);
  }, [latestWeight]);

  const activePreset = useMemo(
    () => VET_DRUG_DOSAGE_PRESETS.find((p) => p.id === presetId) ?? VET_DRUG_DOSAGE_PRESETS[0],
    [presetId]
  );

  const handlePresetChange = (id: string) => {
    setPresetId(id);
    const p = VET_DRUG_DOSAGE_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setDoseMgKg(String(p.defaultDoseMgPerKg));
    setConcMgUnit(String(p.concentrationMgPerUnit));
    setUnitLabel(p.unitLabel);
  };

  const calcResult = useMemo(
    () =>
      calculateVetDosage({
        weightKg: Number(calcWeightKg),
        doseMgPerKg: Number(doseMgKg),
        concentrationMgPerUnit: Number(concMgUnit),
        unitLabel,
        maxSafeDoseMgPerKg: activePreset.maxSafeDoseMgPerKg,
      }),
    [activePreset.maxSafeDoseMgPerKg, calcWeightKg, concMgUnit, doseMgKg, unitLabel]
  );

  const handleWeightSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const kg = Number(newWeightKg.replace(',', '.'));
    if (!Number.isFinite(kg) || kg <= 0 || savingWeight) return;
    setSavingWeight(true);
    setWeightError(null);
    try {
      await onAddWeight(kg, newWeightNote.trim() || undefined);
      setNewWeightKg('');
      setNewWeightNote('');
    } catch (err: any) {
      setWeightError(err?.message ?? 'Hmotnost se nepodařilo zapsat.');
    } finally {
      setSavingWeight(false);
    }
  };

  const handleDeleteClick = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setWeightError(null);
    try {
      await onDeleteWeight(id);
    } catch (err: any) {
      setWeightError(err?.message ?? 'Záznam hmotnosti se nepodařilo smazat.');
    } finally {
      setDeletingId(null);
    }
  };

  const chartPoints = useMemo(() => {
    if (weights.length === 0) return '';
    const vals = weights.map((w) => w.weightKg);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const width = 260;
    const height = 64;
    return weights
      .map((w, idx) => {
        const x = weights.length === 1 ? width / 2 : 10 + (idx / (weights.length - 1)) * (width - 20);
        const y = height - 10 - ((w.weightKg - min) / span) * (height - 20);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [weights]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Weight History + SVG Trend */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Scale size={14} /> Aktuální hmotnost
          </div>
          <div className="tabular-nums" style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>
            {weights.length > 0 ? `${weights[weights.length - 1].weightKg} kg` : 'Nezměřeno'}
          </div>
        </div>

        {weights.length > 0 && (
          <svg
            width="260"
            height="64"
            viewBox="0 0 260 64"
            aria-label="Křivka hmotnosti pacienta"
            style={{
              background: 'var(--vet-sidebar-bg)',
              border: '1px solid var(--vet-border)',
              borderRadius: 10,
            }}
          >
            <polyline
              fill="none"
              stroke="#0b996f"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={chartPoints}
            />
            {weights.map((w, idx) => {
              const vals = weights.map((item) => item.weightKg);
              const min = Math.min(...vals);
              const max = Math.max(...vals);
              const span = max - min || 1;
              const x = weights.length === 1 ? 130 : 10 + (idx / (weights.length - 1)) * 240;
              const y = 54 - ((w.weightKg - min) / span) * 44;
              return <circle key={w.id} cx={x} cy={y} r="3.5" fill="var(--vet-iris)" />;
            })}
          </svg>
        )}
      </div>

      {!loading && weights.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {weights.slice(-4).map((w) => (
            <span
              key={w.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderRadius: 999,
                border: '1px solid var(--vet-border)',
                background: '#ffffff',
                fontSize: 12.5,
              }}
            >
              <strong className="tabular-nums">{w.weightKg} kg</strong>
              <span style={{ color: 'var(--vet-text-muted)' }}>{w.measuredAt.slice(0, 10)}</span>
              <button
                type="button"
                disabled={deletingId === w.id}
                onClick={() => void handleDeleteClick(w.id)}
                title="Odebrat záznam hmotnosti"
                aria-label={`Odebrat hmotnost ${w.weightKg} kg z ${w.measuredAt.slice(0, 10)}`}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--vet-text-muted)',
                  cursor: deletingId === w.id ? 'wait' : 'pointer',
                  padding: 0,
                  display: 'inline-flex',
                }}
              >
                <Trash2 size={12} />
              </button>
            </span>
          ))}
        </div>
      )}

      {weightError && (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: 10,
            background: '#ffecee',
            color: '#b51d37',
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          {weightError}
        </div>
      )}

      <form
        onSubmit={handleWeightSubmit}
        style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
      >
        <div style={{ width: 110 }}>
          <Input
            aria-label="Nová hmotnost v kg"
            value={newWeightKg}
            onChange={(e) => setNewWeightKg(e.target.value)}
            placeholder="Váha (kg)"
            type="number"
            step="0.1"
            min="0.1"
          />
        </div>
        <div style={{ flex: '1 1 150px' }}>
          <Input
            aria-label="Poznámka k vážení"
            value={newWeightNote}
            onChange={(e) => setNewWeightNote(e.target.value)}
            placeholder="Poznámka (např. kontrola)…"
          />
        </div>
        <Button type="submit" variant="secondary" size="sm" disabled={savingWeight || !newWeightKg}>
          <Plus size={14} /> {savingWeight ? 'Ukládám…' : 'Zapsat váhu'}
        </Button>
      </form>

      {/* Interactive Dosage Calculator */}
      <div
        style={{
          padding: 12,
          borderRadius: 12,
          border: '1px solid var(--vet-border)',
          background: 'var(--vet-surface-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600 }}>
          <Calculator size={15} color="var(--vet-iris)" /> Kalkulačka dávky (mg/kg → ml / tbl)
        </div>

        <Field label="Přípravek">
          <Select value={presetId} onChange={(e) => handlePresetChange(e.target.value)}>
            {VET_DRUG_DOSAGE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
          <Field label="Hmotnost (kg)">
            <Input
              type="number"
              step="0.1"
              min="0.1"
              value={calcWeightKg}
              onChange={(e) => setCalcWeightKg(e.target.value)}
            />
          </Field>
          <Field label="Dávka (mg/kg)">
            <Input
              type="number"
              step="0.05"
              min="0.01"
              value={doseMgKg}
              onChange={(e) => setDoseMgKg(e.target.value)}
            />
          </Field>
          <Field label={`Koncentrace (mg/${unitLabel})`}>
            <Input
              type="number"
              step="0.5"
              min="0.1"
              value={concMgUnit}
              onChange={(e) => setConcMgUnit(e.target.value)}
            />
          </Field>
        </div>

        {calcResult.valid && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              paddingTop: 4,
            }}
          >
            <div>
              <span style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Celkem: </span>
              <strong className="tabular-nums">{calcResult.totalMg} mg</strong>
            </div>
            <Badge tone={calcResult.exceedsMaxSafeDose ? 'danger' : 'success'}>
              Podat: {calcResult.roundedUnits} {calcResult.unitLabel}
            </Badge>
          </div>
        )}

        {calcResult.exceedsMaxSafeDose && calcResult.warning && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              color: '#b51d37',
              fontWeight: 600,
            }}
          >
            <AlertTriangle size={14} /> {calcResult.warning}
          </div>
        )}
        <div style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>{activePreset.note}</div>
      </div>
    </div>
  );
};
