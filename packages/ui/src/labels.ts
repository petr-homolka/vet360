import type {
  CalendarLayer,
  CatalogItemType,
  ClientType,
  ExternalIdType,
} from '@vet360/shared-domain';

const CALENDAR_LAYER_LABELS: Record<CalendarLayer, string> = {
  vet_work: 'Pracovní výjezd',
  personal: 'Soukromé události',
  tasks: 'Úkoly a připomínky',
  team: 'Tým a kolegové',
  patient_timeline: 'Časová osa pacienta',
  client_portal: 'Klientský portál',
  inventory_expiry: 'Sklad a expirace',
  legislation: 'Legislativa a STK',
  mailorder: 'Opakované zásilky',
  hospitalization: 'Hospitalizace',
};

export function formatCalendarLayer(layer: CalendarLayer | string): string {
  return CALENDAR_LAYER_LABELS[layer as CalendarLayer] ?? layer;
}

export function formatPriority(priority?: string): string {
  if (priority === 'urgent') return 'Akutní';
  if (priority === 'today') return 'Dnes';
  return 'Běžná';
}

const CLIENT_TYPE_LABELS: Record<ClientType, string> = {
  person: 'Fyzická osoba',
  company: 'Firma / Stáj',
  farm: 'Farma (ÚEHz)',
  municipality: 'Obec / Město',
  rescue_station: 'Záchranná stanice',
};

export function formatClientType(type: ClientType | string): string {
  return CLIENT_TYPE_LABELS[type as ClientType] ?? type;
}

const CATALOG_TYPE_LABELS: Record<CatalogItemType, string> = {
  VISIT_FEE: 'Výjezdné',
  PROCEDURE: 'Veterinární výkon',
  MATERIAL: 'Materiál',
  MEDICATION: 'Léčivo',
  OTHER: 'Ostatní',
};

export function formatCatalogItemType(type: CatalogItemType | string): string {
  return CATALOG_TYPE_LABELS[type as CatalogItemType] ?? type;
}

const VISIT_STATUS_LABELS: Record<string, string> = {
  completed: 'Dokončeno',
  planned: 'Naplánováno',
  no_show_wasted_trip: 'Marný výjezd',
  cancelled: 'Zrušeno',
};

export function formatVisitStatus(status: string): string {
  return VISIT_STATUS_LABELS[status] ?? status;
}

const REQUEST_STATUS_LABELS: Record<string, string> = {
  pending: 'Čeká na schválení',
  approved: 'Potvrzeno',
  rejected: 'Odmítnuto',
};

export function formatRequestStatus(status: string): string {
  return REQUEST_STATUS_LABELS[status] ?? status;
}

const EET_STATUS_LABELS: Record<string, string> = {
  sent: 'Odesláno do EET',
  pending: 'Čeká na odeslání',
  skipped_non_contact: 'Převod (mimo EET)',
  disabled: 'EET vypnuto',
  failed: 'Chyba odeslání',
};

export function formatEetStatus(status: string): string {
  return EET_STATUS_LABELS[status] ?? status;
}

const CALENDAR_STATUS_LABELS: Record<string, string> = {
  scheduled: 'Naplánováno',
  confirmed: 'Potvrzeno',
  alert: 'Upozornění',
  completed: 'Hotovo',
  cancelled: 'Zrušeno',
};

export function formatCalendarStatus(status: string): string {
  return CALENDAR_STATUS_LABELS[status] ?? status;
}

const EXTERNAL_ID_LABELS: Record<ExternalIdType, string> = {
  CHIP: 'Mikročip',
  EAR_TAG: 'Ušní známka',
  PASSPORT: 'Pas',
  EQUINE_UELN: 'UELN koně',
  RING: 'Kroužek',
  TATTOO: 'Tetování',
  CITES: 'CITES',
  CEP: 'CEP',
  UEHZ: 'ÚEHz',
  OTHER: 'Jiné',
};

export function formatExternalIdType(type: ExternalIdType | string): string {
  return EXTERNAL_ID_LABELS[type as ExternalIdType] ?? type;
}

export function formatDateCz(iso?: string | null): string {
  if (!iso) return '—';
  const datePart = iso.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return iso;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return iso;
  return `${day}. ${month}. ${year}`;
}

export function formatPluralCz(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n));
  if (abs === 1) return `${n} ${one}`;
  if (abs >= 2 && abs <= 4) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function formatUnitQtyCz(qty: number, unit: string): string {
  if (unit === 'dávka' || unit === 'davka') {
    return formatPluralCz(qty, 'dávka', 'dávky', 'dávek');
  }
  if (unit === 'tableta') {
    return formatPluralCz(qty, 'tableta', 'tablety', 'tablet');
  }
  return `${qty} ${unit}`;
}
