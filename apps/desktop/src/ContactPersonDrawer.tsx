import React, { useEffect, useState } from 'react';
import type { Client, ClientContactPerson } from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Button,
  createApiClient,
  Field,
  Input,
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
  const [phone, setPhone] = useState('');
  const [phoneSecondary, setPhoneSecondary] = useState('');
  const [email, setEmail] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(initialContact?.fullName ?? '');
    setRole(initialContact?.role ?? '');
    setPhone(initialContact?.phone ?? '');
    setPhoneSecondary(initialContact?.phoneSecondary ?? '');
    setEmail(initialContact?.email ?? '');
    setIsPrimary(Boolean(initialContact?.isPrimary));
    setNotes(initialContact?.notes ?? '');
    setErrorMsg(null);
  }, [open, initialContact, client.id]);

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
      const existing = client.contactPersons ?? [];
      const payloadPerson: ClientContactPerson = {
        id:
          initialContact?.id ??
          `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fullName: trimmedName,
        role: role.trim() || undefined,
        phone: phone.trim() || undefined,
        phoneSecondary: phoneSecondary.trim() || undefined,
        email: email.trim() || undefined,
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
      width={480}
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

        <Field label="Jméno a příjmení" required>
          <Input
            autoFocus
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Např. Jan Dvořák"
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

        <Field label="Telefon">
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+420 777 123 456"
          />
        </Field>

        <Field label="Další telefon">
          <Input
            value={phoneSecondary}
            onChange={(e) => setPhoneSecondary(e.target.value)}
            placeholder="Např. stáj / kancelář"
          />
        </Field>

        <Field label="E-mail">
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="osoba@domena.cz"
          />
        </Field>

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
      </form>
    </SlideoutDrawer>
  );
};
