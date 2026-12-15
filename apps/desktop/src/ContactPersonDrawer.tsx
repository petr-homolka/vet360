import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import {
  formatContactChannelHref,
  resolveContactEmails,
  resolveContactPhones,
  SOCIAL_PLATFORM_LABELS,
  type Client,
  type ClientContactPerson,
  type LabeledContactValue,
  type SocialChannelType,
  type SocialContactEntry,
} from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Button,
  createApiClient,
  DatePicker,
  Field,
  Input,
  Select,
  SlideoutDrawer,
  Switch,
  Textarea,
} from '@vet360/ui';

export {
  formatContactChannelHref,
  resolveContactEmails,
  resolveContactPhones,
  SOCIAL_PLATFORM_LABELS,
};

const CONTACT_ROLE_OPTIONS = [
  { value: 'Majitel' },
  { value: 'Ošetřovatel / Stájník' },
  { value: 'Vedoucí farmy' },
  { value: 'Účetní / Fakturace' },
  { value: 'Rodinný příslušník' },
  { value: 'Správce' },
];

const PHONE_LABELS = ['Mobil', 'Práce', 'Stáj', 'Domů', 'Pohotovost', 'Fax', 'Jiné'];
const EMAIL_LABELS = ['Osobní', 'Pracovní', 'Fakturace', 'Jiné'];

const SOCIAL_PLATFORM_OPTIONS: Array<{ value: SocialChannelType; label: string }> = (
  Object.keys(SOCIAL_PLATFORM_LABELS) as SocialChannelType[]
).map((platform) => ({
  value: platform,
  label: SOCIAL_PLATFORM_LABELS[platform],
}));

const QUICK_CHANNEL_PRESETS: Array<{ platform: SocialChannelType; label: string }> = [
  { platform: 'whatsapp', label: '+ WhatsApp' },
  { platform: 'facebook', label: '+ Facebook' },
  { platform: 'instagram', label: '+ Instagram' },
  { platform: 'messenger', label: '+ Messenger' },
  { platform: 'website', label: '+ Web' },
  { platform: 'other', label: '+ Další kanál' },
];

function channelPlaceholder(platform: SocialChannelType): string {
  switch (platform) {
    case 'whatsapp':
    case 'signal':
      return '+420 777 123 456';
    case 'facebook':
      return 'jmeno.uzivatele nebo https://facebook.com/...';
    case 'instagram':
      return '@uzivatel nebo https://instagram.com/...';
    case 'messenger':
      return 'uzivatel nebo m.me/...';
    case 'telegram':
      return '@uzivatel nebo t.me/...';
    case 'linkedin':
      return 'jmeno-prijmeni nebo URL profilu';
    case 'website':
      return 'https://staj.cz';
    case 'databox':
      return 'ID datové schránky (7 znaků)';
    default:
      return 'Odkaz, identifikátor nebo kontakt…';
  }
}

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export const ContactPersonDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  client: Client;
  initialContact?: ClientContactPerson | null;
  api: ReturnType<typeof createApiClient>;
  onSaved: (client: Client) => void;
}> = ({ open, onClose, client, initialContact, api, onSaved }) => {
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('');
  const [showExtendedIdentity, setShowExtendedIdentity] = useState(false);
  const [titlePrefix, setTitlePrefix] = useState('');
  const [nickname, setNickname] = useState('');
  const [organization, setOrganization] = useState('');

  const [phones, setPhones] = useState<LabeledContactValue[]>([]);
  const [emails, setEmails] = useState<LabeledContactValue[]>([]);
  const [channels, setChannels] = useState<SocialContactEntry[]>([]);

  const [showExtraDetails, setShowExtraDetails] = useState(false);
  const [address, setAddress] = useState('');
  const [birthday, setBirthday] = useState('');

  const [isPrimary, setIsPrimary] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(initialContact?.fullName ?? '');
    setRole(initialContact?.role ?? '');
    const tPrefix = initialContact?.titlePrefix ?? '';
    const nick = initialContact?.nickname ?? '';
    const org = initialContact?.organization ?? '';
    setTitlePrefix(tPrefix);
    setNickname(nick);
    setOrganization(org);
    setShowExtendedIdentity(Boolean(tPrefix || nick || org));

    const hydratedPhones = initialContact ? resolveContactPhones(initialContact) : [];
    setPhones(
      hydratedPhones.length > 0
        ? hydratedPhones.map((p) => ({ ...p }))
        : [{ id: makeUid('ph'), label: 'Mobil', value: '' }]
    );

    const hydratedEmails = initialContact ? resolveContactEmails(initialContact) : [];
    setEmails(
      hydratedEmails.length > 0
        ? hydratedEmails.map((em) => ({ ...em }))
        : [{ id: makeUid('em'), label: 'Osobní', value: '' }]
    );

    setChannels(
      initialContact?.channels?.length
        ? initialContact.channels.map((ch) => ({ ...ch }))
        : []
    );

    const addr = initialContact?.address ?? '';
    const bday = initialContact?.birthday ?? '';
    setAddress(addr);
    setBirthday(bday);
    setShowExtraDetails(Boolean(addr || bday));

    setIsPrimary(Boolean(initialContact?.isPrimary));
    setNotes(initialContact?.notes ?? '');
    setErrorMsg(null);
  }, [open, initialContact, client.id]);

  const addPhoneRow = () => {
    const nextLabel = phones.length === 0 ? 'Mobil' : phones.length === 1 ? 'Stáj' : 'Práce';
    setPhones((prev) => [...prev, { id: makeUid('ph'), label: nextLabel, value: '' }]);
  };

  const addEmailRow = () => {
    const nextLabel = emails.length === 0 ? 'Osobní' : 'Pracovní';
    setEmails((prev) => [...prev, { id: makeUid('em'), label: nextLabel, value: '' }]);
  };

  const addChannelRow = (platform: SocialChannelType) => {
    setChannels((prev) => [...prev, { id: makeUid('ch'), platform, value: '' }]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setErrorMsg('Vyplňte jméno a příjmení kontaktní osoby.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const cleanPhones = phones
        .filter((p) => p.value.trim())
        .map((p) => ({
          id: p.id,
          label: p.label.trim() || 'Mobil',
          value: p.value.trim(),
        }));
      const cleanEmails = emails
        .filter((em) => em.value.trim())
        .map((em) => ({
          id: em.id,
          label: em.label.trim() || 'Osobní',
          value: em.value.trim(),
        }));
      const cleanChannels = channels
        .filter((ch) => ch.value.trim())
        .map((ch) => ({
          id: ch.id,
          platform: ch.platform,
          label: ch.label?.trim() || undefined,
          value: ch.value.trim(),
        }));

      const existing = client.contactPersons ?? [];
      const payloadPerson: ClientContactPerson = {
        id: initialContact?.id ?? makeUid('cp'),
        fullName: trimmedName,
        titlePrefix: titlePrefix.trim() || undefined,
        nickname: nickname.trim() || undefined,
        organization: organization.trim() || undefined,
        role: role.trim() || undefined,
        phone: cleanPhones[0]?.value,
        phoneSecondary: cleanPhones[1]?.value,
        email: cleanEmails[0]?.value,
        phones: cleanPhones.length > 0 ? cleanPhones : undefined,
        emails: cleanEmails.length > 0 ? cleanEmails : undefined,
        channels: cleanChannels.length > 0 ? cleanChannels : undefined,
        address: address.trim() || undefined,
        birthday: birthday.trim() || undefined,
        isPrimary,
        notes: notes.trim() || undefined,
      };

      let nextContacts = initialContact
        ? existing.map((cp) => (cp.id === initialContact.id ? payloadPerson : cp))
        : [...existing, payloadPerson];

      if (isPrimary) {
        nextContacts = nextContacts.map((cp) => ({
          ...cp,
          isPrimary: cp.id === payloadPerson.id,
        }));
      }

      const res = await api.patch<{ client: Client }>(`/api/v1/clients/${client.id}`, {
        contactPersons: nextContacts,
      });
      onSaved(res.client);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Nepodařilo se uložit kontaktní osobu.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialContact) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const nextContacts = (client.contactPersons ?? []).filter(
        (cp) => cp.id !== initialContact.id
      );
      const res = await api.patch<{ client: Client }>(`/api/v1/clients/${client.id}`, {
        contactPersons: nextContacts,
      });
      onSaved(res.client);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Nepodařilo se odstranit kontaktní osobu.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideoutDrawer
      open={open}
      onClose={onClose}
      title={initialContact ? 'Upravit kontaktní osobu' : 'Nová kontaktní osoba'}
      subtitle={client.displayName}
      width={540}
      footer={
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            gap: 10,
          }}
        >
          <div>
            {initialContact && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={saving}
                onClick={() => void handleDelete()}
              >
                Odstranit
              </Button>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Button type="button" variant="tertiary" onClick={onClose} disabled={saving}>
              Zrušit
            </Button>
            <Button type="submit" form="vet-contact-person-form" disabled={saving}>
              {saving ? 'Ukládám…' : 'Uložit'}
            </Button>
          </div>
        </div>
      }
    >
      <form
        id="vet-contact-person-form"
        onSubmit={(e) => void handleSubmit(e)}
        style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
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

        {/* 1. Základní údaje */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label="Jméno a příjmení" required>
            <Input
              autoFocus
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Např. Petr Dvořák"
            />
          </Field>

          <Field label="Role / funkce">
            <AutocompleteInput
              value={role}
              onChange={setRole}
              options={CONTACT_ROLE_OPTIONS}
              allowCreate
              listKey="contact-person-roles"
              placeholder="Vyberte nebo napište roli…"
            />
          </Field>

          <div>
            <button
              type="button"
              onClick={() => setShowExtendedIdentity((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 0',
                border: 'none',
                background: 'transparent',
                color: 'var(--vet-iris)',
                fontFamily: 'inherit',
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {showExtendedIdentity ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              {showExtendedIdentity
                ? 'Skrýt titul, přezdívku a firmu'
                : '+ Titul, oslovení, firma / stáj'}
            </button>

            {showExtendedIdentity && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  marginTop: 10,
                  padding: 12,
                  borderRadius: 12,
                  background: '#f8f9fb',
                  border: '1px solid var(--vet-border-subtle)',
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 10 }}>
                  <Field label="Titul">
                    <Input
                      value={titlePrefix}
                      onChange={(e) => setTitlePrefix(e.target.value)}
                      placeholder="Ing. / MVDr."
                    />
                  </Field>
                  <Field label="Přezdívka / oslovení">
                    <Input
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="Např. Péťa"
                    />
                  </Field>
                </div>
                <Field label="Firma / stáj">
                  <Input
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="Název stáje, farmy nebo společnosti"
                  />
                </Field>
              </div>
            )}
          </div>
        </div>

        {/* 2. Telefony (neomezeně řádků se štítkem) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            paddingTop: 14,
            borderTop: '1px solid var(--vet-border-subtle)',
          }}
        >
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--vet-text)' }}>Telefony</div>
          {phones.map((item, idx) => (
            <div
              key={item.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 132px 34px',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <Input
                type="tel"
                aria-label={`Telefon ${idx + 1}`}
                value={item.value}
                onChange={(e) =>
                  setPhones((prev) =>
                    prev.map((row) => (row.id === item.id ? { ...row, value: e.target.value } : row))
                  )
                }
                placeholder="+420 777 123 456"
              />
              <Select
                aria-label={`Štítek telefonu ${idx + 1}`}
                value={PHONE_LABELS.includes(item.label) ? item.label : 'Jiné'}
                onChange={(e) =>
                  setPhones((prev) =>
                    prev.map((row) => (row.id === item.id ? { ...row, label: e.target.value } : row))
                  )
                }
              >
                {PHONE_LABELS.map((lbl) => (
                  <option key={lbl} value={lbl}>
                    {lbl}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                aria-label={`Odebrat telefon ${idx + 1}`}
                onClick={() => setPhones((prev) => prev.filter((row) => row.id !== item.id))}
                style={{
                  width: 34,
                  height: 36,
                  borderRadius: 10,
                  border: '1px solid var(--vet-border)',
                  background: '#ffffff',
                  color: 'var(--vet-text-muted)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            </div>
          ))}
          <div>
            <Button type="button" variant="secondary" size="sm" onClick={addPhoneRow}>
              <Plus size={14} /> Přidat telefon
            </Button>
          </div>
        </div>

        {/* 3. E-maily (neomezeně řádků se štítkem) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            paddingTop: 14,
            borderTop: '1px solid var(--vet-border-subtle)',
          }}
        >
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--vet-text)' }}>E-maily</div>
          {emails.map((item, idx) => (
            <div
              key={item.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 132px 34px',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <Input
                type="email"
                aria-label={`E-mail ${idx + 1}`}
                value={item.value}
                onChange={(e) =>
                  setEmails((prev) =>
                    prev.map((row) => (row.id === item.id ? { ...row, value: e.target.value } : row))
                  )
                }
                placeholder="osoba@domena.cz"
              />
              <Select
                aria-label={`Štítek e-mailu ${idx + 1}`}
                value={EMAIL_LABELS.includes(item.label) ? item.label : 'Jiné'}
                onChange={(e) =>
                  setEmails((prev) =>
                    prev.map((row) => (row.id === item.id ? { ...row, label: e.target.value } : row))
                  )
                }
              >
                {EMAIL_LABELS.map((lbl) => (
                  <option key={lbl} value={lbl}>
                    {lbl}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                aria-label={`Odebrat e-mail ${idx + 1}`}
                onClick={() => setEmails((prev) => prev.filter((row) => row.id !== item.id))}
                style={{
                  width: 34,
                  height: 36,
                  borderRadius: 10,
                  border: '1px solid var(--vet-border)',
                  background: '#ffffff',
                  color: 'var(--vet-text-muted)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            </div>
          ))}
          <div>
            <Button type="button" variant="secondary" size="sm" onClick={addEmailRow}>
              <Plus size={14} /> Přidat e-mail
            </Button>
          </div>
        </div>

        {/* 4. WhatsApp, sociální sítě a weby */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            paddingTop: 14,
            borderTop: '1px solid var(--vet-border-subtle)',
          }}
        >
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--vet-text)' }}>
            WhatsApp, sociální sítě a weby
          </div>

          {channels.map((ch, idx) => (
            <div
              key={ch.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '150px 1fr 34px',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <Select
                aria-label={`Platforma ${idx + 1}`}
                value={ch.platform}
                onChange={(e) =>
                  setChannels((prev) =>
                    prev.map((row) =>
                      row.id === ch.id
                        ? { ...row, platform: e.target.value as SocialChannelType }
                        : row
                    )
                  )
                }
              >
                {SOCIAL_PLATFORM_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
              <Input
                aria-label={`Účet nebo odkaz ${SOCIAL_PLATFORM_LABELS[ch.platform]}`}
                value={ch.value}
                onChange={(e) =>
                  setChannels((prev) =>
                    prev.map((row) => (row.id === ch.id ? { ...row, value: e.target.value } : row))
                  )
                }
                placeholder={channelPlaceholder(ch.platform)}
              />
              <button
                type="button"
                aria-label={`Odebrat kanál ${SOCIAL_PLATFORM_LABELS[ch.platform]}`}
                onClick={() => setChannels((prev) => prev.filter((row) => row.id !== ch.id))}
                style={{
                  width: 34,
                  height: 36,
                  borderRadius: 10,
                  border: '1px solid var(--vet-border)',
                  background: '#ffffff',
                  color: 'var(--vet-text-muted)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            </div>
          ))}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {QUICK_CHANNEL_PRESETS.map((preset) => (
              <button
                key={preset.platform}
                type="button"
                onClick={() => addChannelRow(preset.platform)}
                style={{
                  padding: '5px 10px',
                  borderRadius: 999,
                  border: '1px solid var(--vet-border)',
                  background: '#ffffff',
                  color: 'var(--vet-iris)',
                  fontFamily: 'inherit',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* 5. Adresa a narozeniny + Hlavní kontakt + Poznámka */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            paddingTop: 14,
            borderTop: '1px solid var(--vet-border-subtle)',
          }}
        >
          <div>
            <button
              type="button"
              onClick={() => setShowExtraDetails((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 0',
                border: 'none',
                background: 'transparent',
                color: 'var(--vet-iris)',
                fontFamily: 'inherit',
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {showExtraDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              {showExtraDetails ? 'Skrýt adresu a narozeniny' : '+ Adresa a narozeniny'}
            </button>

            {showExtraDetails && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  marginTop: 10,
                  padding: 12,
                  borderRadius: 12,
                  background: '#f8f9fb',
                  border: '1px solid var(--vet-border-subtle)',
                }}
              >
                <Field label="Adresa">
                  <Input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Ulice, obec, PSČ"
                  />
                </Field>
                <Field label="Datum narození">
                  <DatePicker
                    value={birthday}
                    onChange={setBirthday}
                    placeholder="Vyberte datum…"
                  />
                </Field>
              </div>
            )}
          </div>

          <Switch
            checked={isPrimary}
            onChange={setIsPrimary}
            label="Hlavní kontaktní osoba"
          />

          <Field label="Poznámka ke kontaktní osobě">
            <Textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Kdy volat, za co odpovídá, vyzvedávání léků…"
            />
          </Field>
        </div>
      </form>
    </SlideoutDrawer>
  );
};
