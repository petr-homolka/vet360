import type {
  ClientContactPerson,
  LabeledContactValue,
  SocialChannelType,
  SocialContactEntry,
} from './types.js';

export const SOCIAL_PLATFORM_LABELS: Record<SocialChannelType, string> = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  instagram: 'Instagram',
  messenger: 'Messenger',
  signal: 'Signal',
  telegram: 'Telegram',
  linkedin: 'LinkedIn',
  website: 'Web',
  databox: 'Datová schránka',
  other: 'Jiné',
};

export function isValidSocialPlatform(val: unknown): val is SocialChannelType {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(SOCIAL_PLATFORM_LABELS, val)
  );
}

/**
 * Formats a social/messaging entry into a clickable URI when applicable.
 */
export function formatContactChannelHref(ch: SocialContactEntry): string | null {
  const raw = ch.value.trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;

  switch (ch.platform) {
    case 'whatsapp': {
      const digits = raw.replace(/[^\d]/g, '');
      if (digits.length >= 6) return `https://wa.me/${digits}`;
      return null;
    }
    case 'facebook': {
      const handle = raw.replace(/^@/, '');
      return `https://www.facebook.com/${encodeURIComponent(handle)}`;
    }
    case 'instagram': {
      const handle = raw.replace(/^@/, '');
      return `https://www.instagram.com/${encodeURIComponent(handle)}`;
    }
    case 'messenger': {
      const handle = raw.replace(/^@/, '');
      return `https://m.me/${encodeURIComponent(handle)}`;
    }
    case 'telegram': {
      const handle = raw.replace(/^@/, '');
      return `https://t.me/${encodeURIComponent(handle)}`;
    }
    case 'linkedin': {
      const handle = raw.replace(/^@/, '');
      return handle.includes('/')
        ? `https://www.linkedin.com/${handle.replace(/^\/+/, '')}`
        : `https://www.linkedin.com/in/${encodeURIComponent(handle)}`;
    }
    case 'website':
    case 'other':
      return raw.includes('.') && !/\s/.test(raw) ? `https://${raw}` : null;
    case 'signal': {
      const digits = raw.replace(/[^\d+]/g, '');
      return digits.length >= 6 ? `https://signal.me/#p/${digits}` : null;
    }
    case 'databox':
    default:
      return null;
  }
}

export function resolveContactPhones(cp: Partial<ClientContactPerson>): LabeledContactValue[] {
  if (Array.isArray(cp.phones) && cp.phones.length > 0) {
    return cp.phones.filter((p) => p && p.value?.trim());
  }
  const out: LabeledContactValue[] = [];
  if (cp.phone?.trim()) {
    out.push({ id: `${cp.id ?? 'cp'}_ph_0`, label: 'Mobil', value: cp.phone.trim() });
  }
  if (cp.phoneSecondary?.trim()) {
    out.push({
      id: `${cp.id ?? 'cp'}_ph_1`,
      label: 'Další telefon',
      value: cp.phoneSecondary.trim(),
    });
  }
  return out;
}

export function resolveContactEmails(cp: Partial<ClientContactPerson>): LabeledContactValue[] {
  if (Array.isArray(cp.emails) && cp.emails.length > 0) {
    return cp.emails.filter((e) => e && e.value?.trim());
  }
  if (cp.email?.trim()) {
    return [{ id: `${cp.id ?? 'cp'}_em_0`, label: 'Osobní', value: cp.email.trim() }];
  }
  return [];
}
