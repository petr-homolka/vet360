import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Star, Trash2, X } from 'lucide-react';
import type { Client, ClientContactPerson, ClientType } from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Button,
  createApiClient,
  Field,
  Input,
  Select,
  SlideoutDrawer,
  Switch,
  Textarea,
} from '@vet360/ui';

const CONTACT_ROLE_OPTIONS = [
  { value: 'Majitel' },
  { value: 'Ošetřovatel / Stájník' },
  { value: 'Vedoucí farmy' },
  { value: 'Účetní / Fakturace' },
  { value: 'Rodinný příslušník' },
  { value: 'Správce' },
];

const COUNTRY_OPTIONS = [
  { value: 'Česká republika' },
  { value: 'Slovensko' },
  { value: 'Německo' },
  { value: 'Rakousko' },
  { value: 'Polsko' },
];

const PRESET_TAGS = [
  'VIP',
  'Stálý klient',
  'Měsíční fakturace',
  'Smluvní chov',
  'Velkochov',
];

const SectionDivider: React.FC<{
  title: string;
  open?: boolean;
  onToggle?: () => void;
  action?: React.ReactNode;
}> = ({ title, open, onToggle, action }) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingTop: 10,
      paddingBottom: 10,
      borderBottom: '1px solid var(--vet-border)',
    }}
  >
    {onToggle ? (
      <button
        type="button"
        onClick={onToggle}
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: 0,
          border: 'none',
          background: 'transparent',
          color: 'var(--vet-text)',
          fontFamily: 'inherit',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            lineHeight: '24px',
            fontWeight: 600,
            color: 'var(--vet-text)',
          }}
        >
          {title}
        </h3>
      </button>
    ) : (
      <h3
        style={{
          margin: 0,
          fontSize: 16,
          lineHeight: '24px',
          fontWeight: 600,
          color: 'var(--vet-text)',
        }}
      >
        {title}
      </h3>
    )}
    {action}
  </div>
);

export function htmlToPlainText(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const ClientFormDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  existingCities: string[];
  api: ReturnType<typeof createApiClient>;
  initialClient?: Client;
  initialFocus?: 'general' | 'contacts';
  onSaved: (client: Client) => Promise<void> | void;
}> = ({
  open,
  onClose,
  existingCities,
  api,
  initialClient,
  initialFocus = 'general',
  onSaved,
}) => {
  const isEdit = Boolean(initialClient);

  const [type, setType] = useState<ClientType>('person');
  const [ico, setIco] = useState('');
  const [dic, setDic] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [farmNumber, setFarmNumber] = useState('');

  const [phone, setPhone] = useState('');
  const [phoneSecondary, setPhoneSecondary] = useState('');
  const [email, setEmail] = useState('');
  const [fax, setFax] = useState('');
  const [dataBoxId, setDataBoxId] = useState('');
  const [website, setWebsite] = useState('');

  const [billingStreet, setBillingStreet] = useState('');
  const [billingZip, setBillingZip] = useState('');
  const [billingCity, setBillingCity] = useState('');
  const [billingCountry, setBillingCountry] = useState('Česká republika');

  const [hasFieldAddress, setHasFieldAddress] = useState(false);
  const [fieldStreet, setFieldStreet] = useState('');
  const [fieldZip, setFieldZip] = useState('');
  const [fieldCity, setFieldCity] = useState('');
  const [gpsLat, setGpsLat] = useState('');
  const [gpsLng, setGpsLng] = useState('');
  const [arrivalNote, setArrivalNote] = useState('');

  const [contactPersons, setContactPersons] = useState<ClientContactPerson[]>([]);

  const [preferredPaymentMethod, setPreferredPaymentMethod] = useState<
    NonNullable<Client['preferredPaymentMethod']>
  >('bank_transfer');
  const [dueDays, setDueDays] = useState('14');
  const [bankAccount, setBankAccount] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState('');
  const [notes, setNotes] = useState('');

  const [aresNotice, setAresNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [addressOpen, setAddressOpen] = useState(true);
  const [extraContactsOpen, setExtraContactsOpen] = useState(false);
  const [personsOpen, setPersonsOpen] = useState(false);
  const [billingOpen, setBillingOpen] = useState(true);

  const resetForm = (client?: Client, focus: 'general' | 'contacts' = 'general') => {
    const resolvedType = client?.type ?? 'person';
    setType(resolvedType);
    setIco(client?.ico ?? '');
    setDic(client?.dic ?? '');
    setDisplayName(client?.displayName ?? '');
    setFarmNumber(client?.farmNumber ?? '');

    setPhone(client?.phone ?? '');
    setPhoneSecondary(client?.phoneSecondary ?? '');
    setEmail(client?.email ?? '');
    setFax(client?.fax ?? '');
    setDataBoxId(client?.dataBoxId ?? '');
    setWebsite(client?.website ?? '');

    setBillingStreet(client?.billingAddress?.street ?? '');
    setBillingZip(client?.billingAddress?.zip ?? '');
    setBillingCity(client?.billingAddress?.city ?? '');
    setBillingCountry(
      client?.billingAddress?.country && client.billingAddress.country !== 'CZ'
        ? client.billingAddress.country
        : 'Česká republika'
    );

    const hasField = Boolean(
      client?.fieldAddress?.street ||
        client?.fieldAddress?.city ||
        client?.gpsLat !== undefined ||
        client?.gpsLng !== undefined
    );
    setHasFieldAddress(hasField);
    setFieldStreet(client?.fieldAddress?.street ?? '');
    setFieldZip(client?.fieldAddress?.zip ?? '');
    setFieldCity(client?.fieldAddress?.city ?? '');
    setGpsLat(client?.gpsLat !== undefined ? String(client.gpsLat) : '');
    setGpsLng(client?.gpsLng !== undefined ? String(client.gpsLng) : '');
    setArrivalNote(client?.arrivalNote ?? '');

    const nextContacts = client?.contactPersons?.map((cp) => ({ ...cp })) ?? [];
    if (focus === 'contacts' && nextContacts.length === 0) {
      nextContacts.push({
        id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fullName: '',
        role: '',
        phone: '',
        phoneSecondary: '',
        email: '',
        isPrimary: true,
        notes: '',
      });
    }
    setContactPersons(nextContacts);

    setPreferredPaymentMethod(client?.preferredPaymentMethod ?? 'bank_transfer');
    setDueDays(client?.dueDays !== undefined ? String(client.dueDays) : '14');
    setBankAccount(client?.bankAccount ?? '');
    setTags(client?.tags ? [...client.tags] : []);
    setCustomTagInput('');
    setNotes(htmlToPlainText(client?.notes));

    setAddressOpen(true);
    setExtraContactsOpen(
      resolvedType !== 'person' ||
        Boolean(
          client?.phoneSecondary ||
            client?.fax ||
            client?.dataBoxId ||
            client?.website ||
            client?.farmNumber ||
            client?.ico ||
            client?.dic
        )
    );
    setPersonsOpen(focus === 'contacts' || resolvedType !== 'person' || nextContacts.length > 0);
    setBillingOpen(true);

    setAresNotice(null);
    setErrorMsg(null);
  };

  useEffect(() => {
    if (open) {
      resetForm(initialClient, initialFocus);
    }
  }, [open, initialClient, initialFocus]);

  const cityOptions = useMemo(() => {
    const merged = Array.from(
      new Set([...existingCities, 'Benešov', 'Vlašim', 'Říčany', 'Praha', 'Sedlčany', 'Tábor'])
    );
    return merged.map((c) => ({ value: c }));
  }, [existingCities]);

  const lookupAres = async () => {
    const digits = ico.replace(/\D/g, '');
    if (digits.length !== 8) {
      setAresNotice('Zadejte prosím 8místné IČO.');
      return;
    }
    setAresNotice(null);
    try {
      const res = await api.get<any>(`/api/v1/ares/${digits}`);
      if (res.displayName) setDisplayName(res.displayName);
      if (res.dic) setDic(res.dic);
      if (res.address?.street) setBillingStreet(res.address.street);
      if (res.address?.zip) setBillingZip(res.address.zip);
      if (res.address?.city) setBillingCity(res.address.city);
      setAresNotice(
        res.source === 'ares2-live'
          ? 'Údaje načteny z registru ARES.'
          : 'Offline režim – doplněn zástupný záznam.'
      );
    } catch {
      setAresNotice('Nepodařilo se načíst údaje z registru ARES.');
    }
  };

  const addContactPerson = () => {
    setPersonsOpen(true);
    setContactPersons((prev) => [
      ...prev,
      {
        id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fullName: '',
        role: '',
        phone: '',
        phoneSecondary: '',
        email: '',
        isPrimary: prev.length === 0,
        notes: '',
      },
    ]);
  };

  const updateContact = (idx: number, patch: Partial<ClientContactPerson>) => {
    setContactPersons((prev) =>
      prev.map((cp, i) => (i === idx ? { ...cp, ...patch } : cp))
    );
  };

  const setPrimaryContact = (idx: number) => {
    setContactPersons((prev) =>
      prev.map((cp, i) => ({ ...cp, isPrimary: i === idx ? !cp.isPrimary : false }))
    );
  };

  const removeContact = (idx: number) => {
    setContactPersons((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleTag = (tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const addCustomTag = () => {
    const clean = customTagInput.trim();
    if (!clean) return;
    if (!tags.includes(clean)) {
      setTags((prev) => [...prev, clean]);
    }
    setCustomTagInput('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !phone.trim()) {
      setErrorMsg('Název / jméno klienta a hlavní telefon jsou povinné.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const parsedLat = gpsLat.trim() ? Number(gpsLat.replace(',', '.')) : undefined;
      const parsedLng = gpsLng.trim() ? Number(gpsLng.replace(',', '.')) : undefined;
      const parsedDue = dueDays.trim() ? Math.max(0, Number(dueDays) || 0) : undefined;

      const payload = {
        type,
        displayName: displayName.trim(),
        ico: ico.trim() || (isEdit ? null : undefined),
        dic: dic.trim() || (isEdit ? null : undefined),
        farmNumber: farmNumber.trim() || (isEdit ? null : undefined),
        phone: phone.trim(),
        phoneSecondary: phoneSecondary.trim() || (isEdit ? null : undefined),
        email: email.trim() || (isEdit ? null : undefined),
        fax: fax.trim() || (isEdit ? null : undefined),
        dataBoxId: dataBoxId.trim() || (isEdit ? null : undefined),
        website: website.trim() || (isEdit ? null : undefined),
        billingAddress: {
          street: billingStreet.trim(),
          zip: billingZip.trim(),
          city: billingCity.trim(),
          country: billingCountry.trim() || 'CZ',
        },
        fieldAddress: hasFieldAddress
          ? {
              street: fieldStreet.trim(),
              zip: fieldZip.trim(),
              city: fieldCity.trim(),
              country: billingCountry.trim() || 'CZ',
            }
          : isEdit
            ? null
            : undefined,
        gpsLat: Number.isFinite(parsedLat) ? parsedLat : isEdit ? null : undefined,
        gpsLng: Number.isFinite(parsedLng) ? parsedLng : isEdit ? null : undefined,
        arrivalNote: arrivalNote.trim() || (isEdit ? null : undefined),
        contactPersons: contactPersons.filter((cp) => cp.fullName.trim()),
        preferredPaymentMethod,
        dueDays: parsedDue,
        bankAccount: bankAccount.trim() || (isEdit ? null : undefined),
        tags,
        notes: notes.trim() || (isEdit ? null : undefined),
      };

      const res = isEdit && initialClient
        ? await api.patch<{ client: Client }>(`/api/v1/clients/${initialClient.id}`, payload)
        : await api.post<{ client: Client }>('/api/v1/clients', payload);

      if (!isEdit) resetForm();
      onClose();
      await onSaved(res.client);
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Nepodařilo se uložit klienta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideoutDrawer
      open={open}
      title={isEdit ? `Upravit klienta: ${initialClient?.displayName ?? ''}` : 'Nový klient'}
      width={620}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="tertiary" onClick={onClose}>
            Zrušit
          </Button>
          <Button type="submit" form="client-crm-form" disabled={saving}>
            {saving ? 'Ukládám…' : isEdit ? 'Uložit změny' : 'Uložit klienta'}
          </Button>
        </>
      }
    >
      <form
        id="client-crm-form"
        onSubmit={submit}
        style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      >
        {errorMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: '#ffecee',
              color: '#b51d37',
              fontSize: 14,
              fontWeight: 500,
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* 1. Základní údaje (vždy rozbaleno) */}
        <SectionDivider title="Základní údaje" />

        <Field label="Typ klienta">
          <Select
            allowCreate
            listKey="core-client-types"
            value={type}
            onChange={(e) => {
              const nextType = e.target.value as ClientType;
              setType(nextType);
              if (nextType !== 'person') {
                setExtraContactsOpen(true);
                setPersonsOpen(true);
              }
            }}
          >
            <option value="person">Fyzická osoba</option>
            <option value="company">Firma / Stáj</option>
            <option value="farm">Farma (ÚEHz)</option>
            <option value="municipality">Obec / Město</option>
            <option value="rescue_station">Záchranná stanice</option>
          </Select>
        </Field>

        {type !== 'person' && (
          <>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <Field label="IČO">
                  <Input
                    value={ico}
                    onChange={(e) => setIco(e.target.value)}
                    placeholder="12345678"
                  />
                </Field>
              </div>
              <div style={{ flex: 1 }}>
                <Field label="DIČ">
                  <Input
                    value={dic}
                    onChange={(e) => setDic(e.target.value)}
                    placeholder="CZ12345678"
                  />
                </Field>
              </div>
              <Button type="button" variant="secondary" onClick={lookupAres}>
                ARES
              </Button>
            </div>
            {aresNotice && (
              <div style={{ fontSize: 13.5, color: 'var(--vet-iris)', marginTop: -8 }}>{aresNotice}</div>
            )}
          </>
        )}

        <Field label="Název / Jméno a příjmení" required>
          <Input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Jan Novák / Stáj Podlesí s.r.o."
            required
          />
        </Field>

        <Field label="Hlavní telefon" required>
          <Input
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
            placeholder="info@stajpodlesi.cz"
          />
        </Field>

        {/* 2. Adresy & Příjezd */}
        <SectionDivider
          title="Adresy & Příjezd"
          open={addressOpen}
          onToggle={() => setAddressOpen((v) => !v)}
        />

        {addressOpen && (
          <>
            <Field label="Fakturační adresa — Ulice a číslo popisné">
              <Input
                value={billingStreet}
                onChange={(e) => setBillingStreet(e.target.value)}
                placeholder="Lipová 14"
              />
            </Field>

            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ width: 130, flexShrink: 0 }}>
                <Field label="PSČ">
                  <Input
                    value={billingZip}
                    onChange={(e) => setBillingZip(e.target.value)}
                    placeholder="256 01"
                  />
                </Field>
              </div>
              <div style={{ flex: 1 }}>
                <Field label="Obec">
                  <AutocompleteInput
                    listKey="core-cities"
                    value={billingCity}
                    onChange={setBillingCity}
                    options={cityOptions}
                    placeholder="Benešov"
                  />
                </Field>
              </div>
            </div>

            <Field label="Stát">
              <AutocompleteInput
                listKey="core-countries"
                value={billingCountry}
                onChange={setBillingCountry}
                options={COUNTRY_OPTIONS}
                placeholder="Česká republika"
              />
            </Field>

            <div style={{ paddingTop: 4 }}>
              <Switch
                checked={hasFieldAddress}
                onChange={setHasFieldAddress}
                label="Adresa výjezdu / stáje se liší od fakturační"
              />
            </div>

            {hasFieldAddress && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                  padding: 16,
                  borderRadius: 12,
                  border: '1px solid var(--vet-border)',
                  background: '#fafafa',
                }}
              >
                <Field label="Ulice / název areálu výjezdu">
                  <Input
                    value={fieldStreet}
                    onChange={(e) => setFieldStreet(e.target.value)}
                    placeholder="Areál Podlesí, brána 2"
                  />
                </Field>
                <div style={{ display: 'flex', gap: 10 }}>
                  <div style={{ width: 130, flexShrink: 0 }}>
                    <Field label="PSČ">
                      <Input
                        value={fieldZip}
                        onChange={(e) => setFieldZip(e.target.value)}
                        placeholder="256 01"
                      />
                    </Field>
                  </div>
                  <div style={{ flex: 1 }}>
                    <Field label="Obec výjezdu">
                      <AutocompleteInput
                        listKey="core-cities"
                        value={fieldCity}
                        onChange={setFieldCity}
                        options={cityOptions}
                        placeholder="Benešov"
                      />
                    </Field>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <Field label="GPS šířka (lat)">
                      <Input
                        value={gpsLat}
                        onChange={(e) => setGpsLat(e.target.value)}
                        placeholder="49.7815"
                      />
                    </Field>
                  </div>
                  <div style={{ flex: 1 }}>
                    <Field label="GPS délka (lng)">
                      <Input
                        value={gpsLng}
                        onChange={(e) => setGpsLng(e.target.value)}
                        placeholder="14.6869"
                      />
                    </Field>
                  </div>
                </div>
              </div>
            )}

            <Field label="Instrukce k příjezdu a bráně">
              <Textarea
                rows={2}
                value={arrivalNote}
                onChange={(e) => setArrivalNote(e.target.value)}
                placeholder="Kód od brány, kde zaparkovat, pozor na psy..."
              />
            </Field>
          </>
        )}

        {/* 3. Další kontakty a identifikátory */}
        <SectionDivider
          title="Další kontakty a identifikátory"
          open={extraContactsOpen}
          onToggle={() => setExtraContactsOpen((v) => !v)}
        />

        {extraContactsOpen && (
          <>
            {type === 'person' && (
              <>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <Field label="IČO (OSVČ)">
                      <Input
                        value={ico}
                        onChange={(e) => setIco(e.target.value)}
                        placeholder="12345678"
                      />
                    </Field>
                  </div>
                  <div style={{ flex: 1 }}>
                    <Field label="DIČ">
                      <Input
                        value={dic}
                        onChange={(e) => setDic(e.target.value)}
                        placeholder="CZ12345678"
                      />
                    </Field>
                  </div>
                  <Button type="button" variant="secondary" onClick={lookupAres}>
                    ARES
                  </Button>
                </div>
                {aresNotice && (
                  <div style={{ fontSize: 13.5, color: 'var(--vet-iris)', marginTop: -8 }}>{aresNotice}</div>
                )}
              </>
            )}

            <Field label="Další telefon / mobil">
              <Input
                value={phoneSecondary}
                onChange={(e) => setPhoneSecondary(e.target.value)}
                placeholder="+420 317 721 000"
              />
            </Field>

            <Field label="Fax">
              <Input
                value={fax}
                onChange={(e) => setFax(e.target.value)}
                placeholder="+420 317 721 001"
              />
            </Field>

            <Field label="Datová schránka">
              <Input
                value={dataBoxId}
                onChange={(e) => setDataBoxId(e.target.value)}
                placeholder="ab12cd3"
              />
            </Field>

            <Field label="Webová stránka">
              <Input
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://www.stajpodlesi.cz"
              />
            </Field>

            <Field label="Číslo hospodářství (ÚEHz)">
              <Input
                value={farmNumber}
                onChange={(e) => setFarmNumber(e.target.value)}
                placeholder="CZ 452190-042"
              />
            </Field>
          </>
        )}

        {/* 4. Kontaktní osoby */}
        <SectionDivider
          title={`Kontaktní osoby (${contactPersons.length})`}
          open={personsOpen}
          onToggle={() => setPersonsOpen((v) => !v)}
          action={
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={addContactPerson}
            >
              <Plus size={15} /> Přidat kontaktní osobu
            </Button>
          }
        />

        {personsOpen && (
          contactPersons.length === 0 ? (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                border: '1px dashed var(--vet-border)',
                color: 'var(--vet-text-muted)',
                fontSize: 14,
              }}
            >
              Zatím bez dalších kontaktních osob. Vhodné pro ošetřovatele, vedoucí farem nebo účetní.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {contactPersons.map((cp, idx) => (
                <div
                  key={cp.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    padding: 16,
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    background: '#fafafa',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ fontSize: 15 }}>Kontaktní osoba #{idx + 1}</strong>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setPrimaryContact(idx)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '5px 10px',
                          borderRadius: 999,
                          border: `1px solid ${cp.isPrimary ? 'var(--vet-iris)' : 'var(--vet-border)'}`,
                          background: cp.isPrimary ? 'var(--vet-iris-soft)' : '#ffffff',
                          color: cp.isPrimary ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
                          fontFamily: 'inherit',
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <Star size={13} fill={cp.isPrimary ? 'var(--vet-iris)' : 'none'} />
                        Hlavní kontakt
                      </button>
                      <button
                        type="button"
                        onClick={() => removeContact(idx)}
                        title="Odebrat kontaktní osobu"
                        aria-label={`Odebrat kontaktní osobu ${idx + 1}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 30,
                          height: 30,
                          borderRadius: 8,
                          border: '1px solid var(--vet-border)',
                          background: '#ffffff',
                          color: '#cf1a3b',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <Field label="Jméno a příjmení">
                    <Input
                      value={cp.fullName}
                      onChange={(e) => updateContact(idx, { fullName: e.target.value })}
                      placeholder="Ing. Karel Veselý"
                    />
                  </Field>

                  <Field label="Role / funkce">
                    <AutocompleteInput
                      listKey="crm-contact-roles"
                      value={cp.role ?? ''}
                      onChange={(val) => updateContact(idx, { role: val })}
                      options={CONTACT_ROLE_OPTIONS}
                      placeholder="Vedoucí farmy / Účetní"
                    />
                  </Field>

                  <Field label="Telefon">
                    <Input
                      value={cp.phone ?? ''}
                      onChange={(e) => updateContact(idx, { phone: e.target.value })}
                      placeholder="+420 602 111 222"
                    />
                  </Field>

                  <Field label="Další telefon">
                    <Input
                      value={cp.phoneSecondary ?? ''}
                      onChange={(e) => updateContact(idx, { phoneSecondary: e.target.value })}
                      placeholder="+420 317 721 223"
                    />
                  </Field>

                  <Field label="E-mail">
                    <Input
                      type="email"
                      value={cp.email ?? ''}
                      onChange={(e) => updateContact(idx, { email: e.target.value })}
                      placeholder="vesely@stajpodlesi.cz"
                    />
                  </Field>

                  <Field label="Poznámka ke kontaktní osobě">
                    <Textarea
                      rows={2}
                      value={cp.notes ?? ''}
                      onChange={(e) => updateContact(idx, { notes: e.target.value })}
                      placeholder="Dostupnost, preferovaný kontakt, odpovědnost..."
                    />
                  </Field>
                </div>
              ))}
            </div>
          )
        )}

        {/* 5. Fakturace, štítky & Poznámka klienta */}
        <SectionDivider
          title="Fakturace, štítky & Poznámka klienta"
          open={billingOpen}
          onToggle={() => setBillingOpen((v) => !v)}
        />

        {billingOpen && (
          <>
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ flex: 1 }}>
                <Field label="Preferovaná platba">
                  <Select
                    value={preferredPaymentMethod}
                    onChange={(e) =>
                      setPreferredPaymentMethod(
                        e.target.value as NonNullable<Client['preferredPaymentMethod']>
                      )
                    }
                  >
                    <option value="bank_transfer">Bankovní převod</option>
                    <option value="cash">Hotově</option>
                    <option value="card">Kartou</option>
                    <option value="qr">QR platba</option>
                  </Select>
                </Field>
              </div>
              <div style={{ width: 150, flexShrink: 0 }}>
                <Field label="Splatnost (dny)">
                  <Input
                    type="number"
                    min={0}
                    max={365}
                    value={dueDays}
                    onChange={(e) => setDueDays(e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <Field label="Bankovní účet / IBAN">
              <Input
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                placeholder="123456789/0100"
              />
            </Field>

            <Field label="CRM štítky">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {PRESET_TAGS.map((tag) => {
                    const active = tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        style={{
                          padding: '5px 11px',
                          borderRadius: 999,
                          border: `1px solid ${active ? 'var(--vet-iris)' : 'var(--vet-border)'}`,
                          background: active ? 'var(--vet-iris-soft)' : '#ffffff',
                          color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                          fontFamily: 'inherit',
                          fontSize: 13.5,
                          fontWeight: active ? 600 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {tag}
                      </button>
                    );
                  })}
                  {tags
                    .filter((t) => !PRESET_TAGS.includes(t))
                    .map((tag) => (
                      <span
                        key={tag}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '5px 10px',
                          borderRadius: 999,
                          border: '1px solid #6358de',
                          background: 'var(--vet-iris-soft)',
                          color: 'var(--vet-iris)',
                          fontSize: 13.5,
                          fontWeight: 600,
                        }}
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => toggleTag(tag)}
                          aria-label={`Odebrat štítek ${tag}`}
                          style={{
                            display: 'inline-flex',
                            padding: 0,
                            border: 'none',
                            background: 'transparent',
                            color: 'inherit',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div style={{ flex: 1 }}>
                    <Input
                      value={customTagInput}
                      onChange={(e) => setCustomTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTag();
                        }
                      }}
                      placeholder="Vlastní štítek (např. Bio farma)…"
                    />
                  </div>
                  <Button type="button" variant="secondary" onClick={addCustomTag}>
                    <Plus size={15} /> Přidat
                  </Button>
                </div>
              </div>
            </Field>

            <Field label="Poznámka ke klientovi / firmě">
              <Textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Interní poznámky ke spolupráci, fakturačním podmínkám, historii..."
              />
            </Field>
          </>
        )}
      </form>
    </SlideoutDrawer>
  );
};
