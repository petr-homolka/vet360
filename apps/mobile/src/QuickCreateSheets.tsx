import React, { useEffect, useMemo, useState } from 'react';
import { LocateFixed, Search } from 'lucide-react';
import {
  CATEGORY_SHORT_LABELS,
  getSpeciesByCategory,
  type Client,
  type ClientType,
  type Patient,
  type PatientCategory,
  type SpeciesTaxonomyEntry,
} from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Badge,
  Button,
  Field,
  Input,
  Select,
  SlideoutDrawer,
  Switch,
  Textarea,
} from '@vet360/ui';
import type { AresLookupResponse } from './types.js';

const CATEGORIES: PatientCategory[] = ['COMPANION', 'EQUINE', 'LIVESTOCK', 'EXOTIC', 'WILDLIFE'];

const CLIENT_TYPES: Array<{ id: ClientType; label: string }> = [
  { id: 'person', label: 'Soukromá osoba' },
  { id: 'company', label: 'Firma / stáj' },
  { id: 'farm', label: 'Farma / chov' },
];

const SEX_OPTIONS: Array<{ id: Patient['sex']; label: string }> = [
  { id: 'M', label: 'Samec' },
  { id: 'F', label: 'Samice' },
  { id: 'MN', label: 'Kastrát ♂' },
  { id: 'FN', label: 'Kastrát ♀' },
  { id: 'GROUP', label: 'Skupina' },
];

export const QuickCreateSheet: React.FC<{
  open: boolean;
  initialMode: 'patient' | 'client';
  prefillClientId?: string;
  prefillChipCode?: string;
  clients: Client[];
  onClose: () => void;
  onLookupAres: (ico: string) => Promise<AresLookupResponse>;
  onSearchSpecies: (category: PatientCategory, q: string) => Promise<SpeciesTaxonomyEntry[]>;
  onSearchBreeds: (speciesCode: string, q: string) => Promise<string[]>;
  onCreateClient: (payload: {
    type: ClientType;
    displayName: string;
    ico?: string;
    dic?: string;
    phone: string;
    email?: string;
    street: string;
    city: string;
    zip: string;
    arrivalNote?: string;
    gpsLat?: number;
    gpsLng?: number;
  }) => Promise<Client>;
  onCreatePatient: (payload: {
    clientId: string;
    name: string;
    category: PatientCategory;
    speciesCode: string;
    speciesName: string;
    latinName?: string;
    breed?: string;
    sex: Patient['sex'];
    isFoodProducing: boolean;
    isGroup: boolean;
    animalCount: number;
    chipOrId?: string;
    alertLabel?: string;
  }) => Promise<Patient>;
  onCreatedPatient: (patient: Patient) => void;
}> = ({
  open,
  initialMode,
  prefillClientId,
  prefillChipCode,
  clients,
  onClose,
  onLookupAres,
  onSearchSpecies,
  onSearchBreeds,
  onCreateClient,
  onCreatePatient,
  onCreatedPatient,
}) => {
  const [mode, setMode] = useState<'patient' | 'client'>(initialMode);

  // Client form state
  const [cliType, setCliType] = useState<ClientType>('person');
  const [ico, setIco] = useState('');
  const [dic, setDic] = useState('');
  const [aresBusy, setAresBusy] = useState(false);
  const [aresNotice, setAresNotice] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [street, setStreet] = useState('');
  const [zip, setZip] = useState('');
  const [city, setCity] = useState('');
  const [arrivalNote, setArrivalNote] = useState('');
  const [gpsLat, setGpsLat] = useState<number | undefined>(undefined);
  const [gpsLng, setGpsLng] = useState<number | undefined>(undefined);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);

  // Patient form state
  const [ownerId, setOwnerId] = useState(prefillClientId || clients[0]?.id || '');
  const [category, setCategory] = useState<PatientCategory>('COMPANION');
  const [speciesList, setSpeciesList] = useState<SpeciesTaxonomyEntry[]>(() =>
    getSpeciesByCategory('COMPANION')
  );
  const [speciesCode, setSpeciesCode] = useState('PES');
  const [speciesName, setSpeciesName] = useState('Pes domácí');
  const [latinName, setLatinName] = useState<string | undefined>('Canis lupus familiaris');
  const [breed, setBreed] = useState('');
  const [breedList, setBreedList] = useState<string[]>([]);
  const [patName, setPatName] = useState('');
  const [sex, setSex] = useState<Patient['sex']>('F');
  const [chipOrId, setChipOrId] = useState(prefillChipCode ?? '');
  const [isFoodProducing, setIsFoodProducing] = useState(false);
  const [animalCount, setAnimalCount] = useState('1');
  const [alertLabel, setAlertLabel] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    if (prefillClientId) setOwnerId(prefillClientId);
    else if (!ownerId && clients[0]) setOwnerId(clients[0].id);
    if (prefillChipCode !== undefined) setChipOrId(prefillChipCode);
  }, [clients, initialMode, open, ownerId, prefillChipCode, prefillClientId]);

  // Preload curated + taxonomy species when category changes
  useEffect(() => {
    const fallback = getSpeciesByCategory(category);
    setSpeciesList(fallback);
    if (fallback[0]) {
      setSpeciesCode(fallback[0].code);
      setSpeciesName(fallback[0].czechName);
      setLatinName(fallback[0].latinName);
      setIsFoodProducing(fallback[0].defaultFoodProducing);
    }
    setBreed('');
    if (!open) return;
    void onSearchSpecies(category, '')
      .then((items) => {
        if (items.length > 0) setSpeciesList(items);
      })
      .catch(() => undefined);
  }, [category, onSearchSpecies, open]);

  // Preload breeds for selected speciesCode
  useEffect(() => {
    if (!open || !speciesCode) return;
    void onSearchBreeds(speciesCode, '')
      .then((list) => setBreedList(list))
      .catch(() => setBreedList([]));
  }, [onSearchBreeds, open, speciesCode]);

  const speciesOptions = useMemo(
    () =>
      speciesList.map((s) => ({
        value: s.czechName,
        label: s.czechName,
        subtitle: s.latinName,
        badge: s.code,
        meta: s,
      })),
    [speciesList]
  );

  const breedOptions = useMemo(
    () => breedList.map((b) => ({ value: b, label: b })),
    [breedList]
  );

  const handleAresLookup = async () => {
    const clean = ico.replace(/\D/g, '');
    if (clean.length !== 8) {
      setAresNotice('Zadejte 8místné IČO.');
      return;
    }
    setAresBusy(true);
    setAresNotice(null);
    try {
      const res = await onLookupAres(clean);
      setDisplayName(res.displayName || displayName);
      if (res.dic) setDic(res.dic);
      if (res.address.street) setStreet(res.address.street);
      if (res.address.zip) setZip(res.address.zip);
      if (res.address.city) setCity(res.address.city);
      setAresNotice(
        res.source === 'ares2-live' ? 'Načteno z registru ARES.' : 'Offline režim – doplňte údaje ručně.'
      );
    } catch (err) {
      setAresNotice(err instanceof Error ? err.message : 'ARES se nepodařilo načíst.');
    } finally {
      setAresBusy(false);
    }
  };

  const handleCaptureGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice('GPS poloha není v tomto prohlížeči dostupná.');
      return;
    }
    setGpsNotice('Zjišťuji GPS polohu…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLat(Number(pos.coords.latitude.toFixed(6)));
        setGpsLng(Number(pos.coords.longitude.toFixed(6)));
        setGpsNotice(
          `Uložena poloha ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`
        );
      },
      () => setGpsNotice('Polohu se nepodařilo zaměřit (zkontrolujte oprávnění GPS).'),
      { enableHighAccuracy: true, timeout: 7000 }
    );
  };

  const submitClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !phone.trim()) {
      setError('Jméno / název klienta a telefon jsou povinné.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await onCreateClient({
        type: cliType,
        displayName: displayName.trim(),
        ico: ico.trim() || undefined,
        dic: dic.trim() || undefined,
        phone: phone.trim(),
        email: email.trim() || undefined,
        street: street.trim(),
        city: city.trim(),
        zip: zip.trim(),
        arrivalNote: arrivalNote.trim() || undefined,
        gpsLat,
        gpsLng,
      });
      setOwnerId(created.id);
      setDisplayName('');
      setPhone('');
      setEmail('');
      setStreet('');
      setZip('');
      setCity('');
      setIco('');
      setDic('');
      setArrivalNote('');
      setGpsLat(undefined);
      setGpsLng(undefined);
      setGpsNotice(null);
      setAresNotice(null);
      setMode('patient');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Klienta se nepodařilo založit.');
    } finally {
      setSaving(false);
    }
  };

  const submitPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerId || !patName.trim() || !speciesName.trim()) {
      setError('Vyberte majitele, zadejte jméno pacienta a druh zvířete.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await onCreatePatient({
        clientId: ownerId,
        name: patName.trim(),
        category,
        speciesCode: speciesCode || 'OTH',
        speciesName: speciesName.trim(),
        latinName,
        breed: breed.trim() || undefined,
        sex,
        isFoodProducing,
        isGroup: sex === 'GROUP',
        animalCount: sex === 'GROUP' ? Math.max(1, Number(animalCount) || 1) : 1,
        chipOrId: chipOrId.trim() || undefined,
        alertLabel: alertLabel.trim() || undefined,
      });
      setPatName('');
      setChipOrId('');
      setAlertLabel('');
      setBreed('');
      onClose();
      onCreatedPatient(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pacienta se nepodařilo založit.');
    } finally {
      setSaving(false);
    }
  };

  const formId = mode === 'patient' ? 'mobile-quick-patient-form' : 'mobile-quick-client-form';

  return (
    <SlideoutDrawer
      open={open}
      onClose={onClose}
      title={mode === 'patient' ? 'Nový pacient v terénu' : 'Nový klient / stáj'}
      subtitle={
        mode === 'patient'
          ? 'Automaticky vygeneruje UID a QR kartu'
          : 'Podpora ARES podle IČO i uložení GPS příjezdu'
      }
      width={430}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={onClose}>
            Zrušit
          </Button>
          <Button type="submit" form={formId} disabled={saving} style={{ borderRadius: 14 }}>
            {saving
              ? 'Ukládám…'
              : mode === 'patient'
                ? 'Založit pacienta'
                : 'Uložit klienta & přidat zvíře'}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="vet-app-segmented">
          <button
            type="button"
            className={`vet-app-segmented-btn ${mode === 'patient' ? 'vet-app-segmented-btn-active' : ''}`}
            onClick={() => {
              setError(null);
              setMode('patient');
            }}
          >
            Nový pacient
          </button>
          <button
            type="button"
            className={`vet-app-segmented-btn ${mode === 'client' ? 'vet-app-segmented-btn-active' : ''}`}
            onClick={() => {
              setError(null);
              setMode('client');
            }}
          >
            Nový klient
          </button>
        </div>

        {mode === 'patient' ? (
          <form
            id="mobile-quick-patient-form"
            onSubmit={submitPatient}
            className="vet-app-surface"
            style={{ gap: 14 }}
          >
            <Field label="Majitel / chovatel" required>
              <Select aria-label="Majitel / chovatel" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} searchable>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                onClick={() => setMode('client')}
                style={{
                  alignSelf: 'flex-start',
                  marginTop: 4,
                  border: 'none',
                  background: 'transparent',
                  color: '#6358de',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0,
                  fontFamily: 'inherit',
                }}
              >
                + Klient tu není? Založit nového klienta
              </button>
            </Field>

            <Field label="Kategorie zvířete" required>
              <div className="vet-mobile-pill-scroll">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`vet-mobile-chip ${category === cat ? 'vet-mobile-chip-active' : ''}`}
                    style={category === cat ? undefined : { background: '#f4f5f7', boxShadow: 'none' }}
                    onClick={() => setCategory(cat)}
                  >
                    {CATEGORY_SHORT_LABELS[cat]}
                  </button>
                ))}
              </div>
            </Field>

            <Field label="Druh zvířete" required>
              <AutocompleteInput
                value={speciesName}
                onChange={(val) => setSpeciesName(val)}
                options={speciesOptions}
                minQueryLength={2}
                loadOptions={async (q) => {
                  const items = await onSearchSpecies(category, q);
                  return items.map((s) => ({
                    value: s.czechName,
                    label: s.czechName,
                    subtitle: s.latinName,
                    badge: s.code,
                    meta: s,
                  }));
                }}
                onSelect={(opt) => {
                  const meta = opt.meta as SpeciesTaxonomyEntry | undefined;
                  if (meta) {
                    setSpeciesCode(meta.code);
                    setSpeciesName(meta.czechName);
                    setLatinName(meta.latinName);
                    setIsFoodProducing(meta.defaultFoodProducing);
                  }
                }}
                placeholder="Začněte psát druh (pes, kůň, skot…)"
                required
              />
            </Field>

            <Field label="Plemeno">
              <AutocompleteInput
                value={breed}
                onChange={setBreed}
                options={breedOptions}
                minQueryLength={1}
                loadOptions={async (q) => {
                  const list = await onSearchBreeds(speciesCode, q);
                  return list.map((b) => ({ value: b, label: b }));
                }}
                placeholder="Např. Český teplokrevník, Zlatý retrívr…"
              />
            </Field>

            <Field label="Jméno pacienta / označení skupiny" required>
              <Input
                value={patName}
                onChange={(e) => setPatName(e.target.value)}
                placeholder="Např. Max, Klisna Gina, Výběh sever…"
                required
              />
            </Field>

            <Field label="Pohlaví">
              <div className="vet-mobile-pill-scroll">
                {SEX_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`vet-mobile-chip ${sex === opt.id ? 'vet-mobile-chip-active' : ''}`}
                    style={sex === opt.id ? undefined : { background: '#f4f5f7', boxShadow: 'none' }}
                    onClick={() => setSex(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </Field>

            {sex === 'GROUP' && (
              <Field label="Počet zvířat ve skupině">
                <Input
                  type="number"
                  min="1"
                  value={animalCount}
                  onChange={(e) => setAnimalCount(e.target.value)}
                />
              </Field>
            )}

            <Field label="Číslo čipu / pasu / ušní známky">
              <Input
                value={chipOrId}
                onChange={(e) => setChipOrId(e.target.value)}
                placeholder="Např. 981020004567123 nebo CZ 452190"
              />
            </Field>

            <Switch
              checked={isFoodProducing}
              onChange={setIsFoodProducing}
              label="Potravinové zvíře (hlídat ochranné lhůty)"
            />

            <Field label="Klinické upozornění / alergie (volitelné)">
              <Input
                value={alertLabel}
                onChange={(e) => setAlertLabel(e.target.value)}
                placeholder="Např. Alergie na penicilin, kousavý…"
              />
            </Field>

            {error && (
              <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '8px 12px', whiteSpace: 'normal' }}>
                {error}
              </div>
            )}
          </form>
        ) : (
          <form
            id="mobile-quick-client-form"
            onSubmit={submitClient}
            className="vet-app-surface"
            style={{ gap: 14 }}
          >
            <Field label="Typ klienta">
              <div className="vet-mobile-pill-scroll">
                {CLIENT_TYPES.map((ct) => (
                  <button
                    key={ct.id}
                    type="button"
                    className={`vet-mobile-chip ${cliType === ct.id ? 'vet-mobile-chip-active' : ''}`}
                    style={cliType === ct.id ? undefined : { background: '#f4f5f7', boxShadow: 'none' }}
                    onClick={() => setCliType(ct.id)}
                  >
                    {ct.label}
                  </button>
                ))}
              </div>
            </Field>

            {cliType !== 'person' && (
              <Field label="IČO (načtení z ARES)">
                <div style={{ display: 'flex', gap: 8 }}>
                  <Input
                    value={ico}
                    onChange={(e) => setIco(e.target.value)}
                    placeholder="8 číslic IČO"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={aresBusy}
                    onClick={handleAresLookup}
                    style={{ flexShrink: 0, borderRadius: 12 }}
                  >
                    <Search size={15} />
                    {aresBusy ? 'Hledám…' : 'ARES'}
                  </Button>
                </div>
                {aresNotice && (
                  <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', marginTop: 4 }}>
                    {aresNotice}
                  </div>
                )}
              </Field>
            )}

            <Field label="Jméno nebo název stáje / firmy" required>
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Např. Ranč Dubová s.r.o. nebo Petr Veselý"
                required
              />
            </Field>

            <Field label="Telefon" required>
              <Input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+420 777 123 456"
                required
              />
            </Field>

            <Field label="E-mail">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="klient@email.cz"
              />
            </Field>

            <Field label="Ulice a číslo">
              <Input
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="Např. Podlesí 42"
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 10 }}>
              <Field label="PSČ">
                <Input value={zip} onChange={(e) => setZip(e.target.value)} placeholder="257 56" />
              </Field>
              <Field label="Obec / město">
                <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Neveklov" />
              </Field>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCaptureGps}
                style={{ borderRadius: 12 }}
              >
                <LocateFixed size={15} />
                Uložit mou GPS polohu
              </Button>
              {gpsNotice && <Badge tone={gpsLat !== undefined ? 'success' : 'neutral'}>{gpsNotice}</Badge>}
            </div>

            <Field label="Poznámka k příjezdu (s diktováním)">
              <Textarea
                rows={3}
                value={arrivalNote}
                onChange={(e) => setArrivalNote(e.target.value)}
                placeholder="Kód brány, kde zaparkovat, pozor na psa na dvoře…"
              />
            </Field>

            {error && (
              <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '8px 12px', whiteSpace: 'normal' }}>
                {error}
              </div>
            )}
          </form>
        )}
      </div>
    </SlideoutDrawer>
  );
};
