import {
  addDaysIso,
  formatContactChannelHref,
  resolveContactPhones,
  resolveContactEmails,
  type Client,
} from '@vet360/shared-domain';
import type { MobileBatch } from './types.js';

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const to = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((to - from) / 86_400_000);
}

export function formatCzDate(iso?: string): string {
  if (!iso) return '—';
  const raw = iso.slice(0, 10);
  const parts = raw.split('-');
  if (parts.length !== 3) return iso;
  return `${Number(parts[2])}. ${Number(parts[1])}. ${parts[0]}`;
}

export function formatCzTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
}

export function formatCzDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatCzDate(iso);
  return `${formatCzDate(iso)} ${formatCzTime(iso)}`;
}

export function formatClientAddress(client?: Client): string {
  if (!client) return '';
  const addr = client.fieldAddress ?? client.billingAddress;
  if (!addr) return '';
  return [addr.street, [addr.zip, addr.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

export function buildMapsUrl(opts: {
  gpsLat?: number;
  gpsLng?: number;
  address?: string;
}): string | null {
  if (typeof opts.gpsLat === 'number' && typeof opts.gpsLng === 'number') {
    return `https://www.google.com/maps/search/?api=1&query=${opts.gpsLat},${opts.gpsLng}`;
  }
  const q = opts.address?.trim();
  if (!q) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function getClientPrimaryPhone(client?: Client): string | null {
  if (!client) return null;
  if (client.phone?.trim()) return client.phone.trim();
  for (const cp of client.contactPersons ?? []) {
    const phones = resolveContactPhones(cp);
    if (phones[0]?.value) return phones[0].value;
  }
  return client.phoneSecondary?.trim() || null;
}

export function getClientPrimaryEmail(client?: Client): string | null {
  if (!client) return null;
  if (client.email?.trim()) return client.email.trim();
  for (const cp of client.contactPersons ?? []) {
    const emails = resolveContactEmails(cp);
    if (emails[0]?.value) return emails[0].value;
  }
  return null;
}

function normalizePhoneDigitsForWa(phone: string): string | null {
  let digits = phone.replace(/[^\d]/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 9) digits = `420${digits}`;
  return digits.length >= 9 ? digits : null;
}

export function getClientWhatsAppHref(client?: Client, messageText?: string): string | null {
  if (!client) return null;
  let baseUrl: string | null = null;
  for (const cp of client.contactPersons ?? []) {
    const waEntry = (cp.channels ?? []).find((ch) => ch.platform === 'whatsapp');
    if (waEntry) {
      baseUrl = formatContactChannelHref(waEntry);
      if (baseUrl) break;
    }
  }
  if (!baseUrl) {
    const phone = getClientPrimaryPhone(client);
    if (phone) {
      const digits = normalizePhoneDigitsForWa(phone);
      if (digits) baseUrl = `https://wa.me/${digits}`;
    }
  }
  if (!baseUrl) return null;
  if (!messageText) return baseUrl;
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}text=${encodeURIComponent(messageText)}`;
}

export function buildDelayMessage(minutes: number, vetName?: string): string {
  const sig = vetName ? ` ${vetName}` : '';
  return `Dobrý den, omlouvám se, na dnešní veterinární návštěvu budu mít cca +${minutes} min zpoždění.${sig}`;
}

export function buildDelaySmsHref(phone: string, minutes: number, vetName?: string): string {
  return `sms:${phone.replace(/\s+/g, '')}?body=${encodeURIComponent(buildDelayMessage(minutes, vetName))}`;
}

export interface BatchHealthStatus {
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysToExpiry: number;
  openedExpiryIso: string | null;
  openedDaysLeft: number | null;
  isOpenedExpired: boolean;
  isLowStock: boolean;
}

export function getBatchStatus(batch: MobileBatch, today = todayIso()): BatchHealthStatus {
  const expDay = batch.expirationDate.slice(0, 10);
  const daysToExpiry = daysBetweenIso(today, expDay);
  const isExpired = expDay < today;
  const isExpiringSoon = !isExpired && daysToExpiry <= 30;

  let openedExpiryIso: string | null = null;
  let openedDaysLeft: number | null = null;
  let isOpenedExpired = false;

  if (batch.openedAt && batch.openedShelfLifeDays) {
    openedExpiryIso = addDaysIso(batch.openedAt.slice(0, 10), batch.openedShelfLifeDays);
    openedDaysLeft = daysBetweenIso(today, openedExpiryIso);
    isOpenedExpired = openedExpiryIso < today;
  }

  return {
    isExpired,
    isExpiringSoon,
    daysToExpiry,
    openedExpiryIso,
    openedDaysLeft,
    isOpenedExpired,
    isLowStock: batch.stockQty <= batch.minStockQty,
  };
}

export function isVanLocationType(type?: string): boolean {
  return type === 'mobile_van';
}

export function sortBatchesVanFirst(
  batches: MobileBatch[],
  vanLocationIds: Set<string>
): MobileBatch[] {
  return [...batches].sort((a, b) => {
    const aVan = vanLocationIds.has(a.locationId) ? 0 : 1;
    const bVan = vanLocationIds.has(b.locationId) ? 0 : 1;
    if (aVan !== bVan) return aVan - bVan;
    return a.medicationName.localeCompare(b.medicationName, 'cs');
  });
}
