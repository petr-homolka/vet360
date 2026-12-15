export type UserRole =
  | 'superadmin'
  | 'practice_admin'
  | 'vet_admin'
  | 'vet_doctor'
  | 'assistant'
  | 'accountant_readonly'
  | 'client_portal';

export type ModuleId =
  | 'M01'
  | 'M02'
  | 'M03'
  | 'M04'
  | 'M05'
  | 'M06'
  | 'M07'
  | 'M08'
  | 'M09'
  | 'M10'
  | 'M11'
  | 'M12'
  | 'M13';

export type PracticeModuleFlags = Record<ModuleId, boolean>;

export interface Practice {
  id: string;
  name: string;
  ico?: string;
  dic?: string;
  isVatPayer: boolean;
  iban?: string;
  phone?: string;
  email?: string;
  website?: string;
  street?: string;
  city?: string;
  zip?: string;
  country?: string;
  isActive: boolean;
  createdAt: string;
}

export type VatRateCategory = 'standard' | 'reduced' | 'zero' | (string & {});

export interface VatRateScheduleEntry {
  id: string;
  category?: VatRateCategory;
  rate: number;
  validFrom: string; // YYYY-MM-DD
  label?: string;
}

export interface PracticeSettings {
  timezone: string;
  timeFormat: '24h' | '12h';
  dateFormat: 'DD.MM.YYYY' | 'DD-MM-YYYY' | 'YYYY-MM-DD';
  notifyActivity: boolean;
  notifyLowStock: boolean;
  lowStockThreshold: number;
  emailInvoices: boolean;
  supportAccess: boolean;
  marketingUpdates: boolean;
  communicationChannels: { email: boolean; sms: boolean };
  language: 'cs' | 'sk' | 'en';
  currency: 'CZK' | 'EUR';
  defaultVatRate: number;
  vatRateSchedule?: VatRateScheduleEntry[];
  aiDictationEnabled: boolean;
  aiSoapAutoStructure: boolean;
  aiTone: 'clinical' | 'friendly' | 'concise';
  aiMaskSensitiveData: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption?: 'tls' | 'ssl' | 'none';
  smtpLogin: string;
  smtpFromName: string;
  smtpFromEmail?: string;
  smtpBlockUnauthorizedIps: boolean;
  authorizedIps: string[];
  crmNotifications: {
    newVisit: boolean;
    overdueInvoice: boolean;
    vaccineReminder: boolean;
    labResult: boolean;
  };
  kanbanStages: Array<{ id: string; label: string; color: string }>;
  customAttributes: Array<{
    id: string;
    entity: 'patient' | 'client' | 'visit';
    label: string;
    type: 'text' | 'number' | 'date' | 'boolean';
  }>;
  consentGroups: Array<{
    id: string;
    name: string;
    required: boolean;
    text?: string;
    retentionYears?: number;
    version?: string;
    updatedAt?: string;
  }>;
  invoiceDueDays: number;
}

export function resolveActiveVatRate(
  schedule: VatRateScheduleEntry[] | undefined,
  fallbackRate = 21,
  asOfDate = new Date().toISOString().slice(0, 10)
): {
  activeRate: number;
  activeEntry?: VatRateScheduleEntry;
  activeByCategory: Record<string, VatRateScheduleEntry>;
  entries: Array<VatRateScheduleEntry & { status: 'active' | 'scheduled' | 'inactive' }>;
} {
  const list =
    Array.isArray(schedule) && schedule.length > 0
      ? [...schedule].sort((a, b) => a.validFrom.localeCompare(b.validFrom))
      : [
          {
            id: 'vat_std_2024',
            category: 'standard' as VatRateCategory,
            rate: fallbackRate,
            validFrom: '2024-01-01',
            label: 'Základní sazba (veterinární výkony a služby)',
          },
          {
            id: 'vat_red_2024',
            category: 'reduced' as VatRateCategory,
            rate: 12,
            validFrom: '2024-01-01',
            label: 'Snížená sazba (samostatný prodej léčiv)',
          },
          {
            id: 'vat_zero_2024',
            category: 'zero' as VatRateCategory,
            rate: 0,
            validFrom: '2024-01-01',
            label: 'Osvobozeno / bez DPH (0 %)',
          },
        ];

  const dateStr = asOfDate.slice(0, 10);

  // Determine the active entry independently per VAT category (standard, reduced, zero, custom)
  const activeIdxByCat = new Map<string, number>();
  const firstIdxByCat = new Map<string, number>();

  for (let i = 0; i < list.length; i++) {
    const cat = list[i].category ?? 'standard';
    if (!firstIdxByCat.has(cat)) {
      firstIdxByCat.set(cat, i);
    }
    if (list[i].validFrom <= dateStr) {
      activeIdxByCat.set(cat, i);
    }
  }
  for (const [cat, firstIdx] of firstIdxByCat.entries()) {
    if (!activeIdxByCat.has(cat)) {
      activeIdxByCat.set(cat, firstIdx);
    }
  }

  const activeByCategory: Record<string, VatRateScheduleEntry> = {};
  for (const [cat, idx] of activeIdxByCat.entries()) {
    activeByCategory[cat] = list[idx];
  }

  const entries = list.map((item, idx) => {
    const cat = item.category ?? 'standard';
    const isCatActive = activeIdxByCat.get(cat) === idx;
    return {
      ...item,
      category: cat,
      status: (isCatActive
        ? 'active'
        : item.validFrom > dateStr
          ? 'scheduled'
          : 'inactive') as 'active' | 'scheduled' | 'inactive',
    };
  });

  const activeEntry = activeByCategory['standard'] ?? Object.values(activeByCategory)[0];
  return {
    activeRate: activeEntry ? activeEntry.rate : fallbackRate,
    activeEntry,
    activeByCategory,
    entries,
  };
}

export const DEFAULT_PRACTICE_SETTINGS: PracticeSettings = {
  timezone: 'Europe/Prague',
  timeFormat: '24h',
  dateFormat: 'DD.MM.YYYY',
  notifyActivity: true,
  notifyLowStock: true,
  lowStockThreshold: 10,
  emailInvoices: true,
  supportAccess: true,
  marketingUpdates: false,
  communicationChannels: { email: true, sms: false },
  language: 'cs',
  currency: 'CZK',
  defaultVatRate: 21,
  vatRateSchedule: [
    {
      id: 'vat_std_2024',
      category: 'standard',
      rate: 21,
      validFrom: '2024-01-01',
      label: 'Základní sazba (veterinární výkony a služby)',
    },
    {
      id: 'vat_red_2024',
      category: 'reduced',
      rate: 12,
      validFrom: '2024-01-01',
      label: 'Snížená sazba (samostatný prodej léčiv)',
    },
    {
      id: 'vat_zero_2024',
      category: 'zero',
      rate: 0,
      validFrom: '2024-01-01',
      label: 'Osvobozeno / bez DPH (0 %)',
    },
  ],
  aiDictationEnabled: true,
  aiSoapAutoStructure: true,
  aiTone: 'clinical',
  aiMaskSensitiveData: true,
  smtpHost: 'smtp.webglobe.cz',
  smtpPort: 465,
  smtpEncryption: 'ssl',
  smtpLogin: '',
  smtpFromName: 'Vetivo Ordinace',
  smtpFromEmail: '',
  smtpBlockUnauthorizedIps: false,
  authorizedIps: [],
  crmNotifications: {
    newVisit: true,
    overdueInvoice: true,
    vaccineReminder: true,
    labResult: true,
  },
  kanbanStages: [
    { id: 'scheduled', label: 'Naplánováno', color: '#6358de' },
    { id: 'in_progress', label: 'V ordinaci / výjezdu', color: '#009260' },
    { id: 'waiting_lab', label: 'Čeká na laboratoř', color: '#d97706' },
    { id: 'completed', label: 'Dokončeno', color: '#0f766e' },
  ],
  customAttributes: [
    { id: 'attr_insurance', entity: 'patient', label: 'Pojišťovna mazlíčka', type: 'text' },
    { id: 'attr_stable_zone', entity: 'client', label: 'Výjezdní zóna', type: 'text' },
  ],
  consentGroups: [
    {
      id: 'gdpr_care',
      name: 'Souhlas se zpracováním údajů pro veterinární péči',
      required: true,
      version: '1.0',
      retentionYears: 5,
      text: 'Beru na vědomí, že veterinární praxe zpracovává mé kontaktní a fakturační údaje a zdravotní dokumentaci mých zvířat za účelem poskytování veterinární péče a plnění zákonných povinností dle zákona č. 166/1999 Sb. (veterinární zákon) a nařízení GDPR (EU) 2016/679.',
    },
    {
      id: 'gdpr_vaccine',
      name: 'E-mailové a SMS upomínky vakcinací',
      required: false,
      version: '1.0',
      retentionYears: 3,
      text: 'Souhlasím se zasíláním e-mailových a SMS připomínek blížících se termínů očkování, odčervení, preventivních kontrol a domluvených výjezdů. Tento souhlas mohu kdykoli odvolat.',
    },
    {
      id: 'gdpr_portal',
      name: 'Zpřístupnění zpráv v portálu majitele',
      required: false,
      version: '1.0',
      retentionYears: 5,
      text: 'Souhlasím se zpřístupněním lékařských zpráv, výsledků vyšetření, očkovacího kalendáře a dokladů k mým zvířatům v zabezpečeném Klientském portálu Vetivo.',
    },
  ],
  invoiceDueDays: 14,
};

export interface User {
  id: string;
  practiceId: string;
  clientId?: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export type LocationType = 'mobile_van' | 'home_base' | 'clinic' | (string & {});

export interface Location {
  id: string;
  practiceId: string;
  name: string;
  type: LocationType;
  address?: string;
  isActive: boolean;
}

export type ClientType =
  | 'person'
  | 'company'
  | 'farm'
  | 'municipality'
  | 'rescue_station';

export interface Address {
  street: string;
  city: string;
  zip: string;
  country: string;
}

export interface LabeledContactValue {
  id: string;
  label: string;
  value: string;
}

export type SocialChannelType =
  | 'whatsapp'
  | 'facebook'
  | 'instagram'
  | 'messenger'
  | 'signal'
  | 'telegram'
  | 'linkedin'
  | 'website'
  | 'databox'
  | 'other';

export interface SocialContactEntry {
  id: string;
  platform: SocialChannelType;
  label?: string;
  value: string;
}

export interface ClientContactPerson {
  id: string;
  fullName: string;
  titlePrefix?: string;
  nickname?: string;
  organization?: string;
  role?: string;
  phone?: string;
  phoneSecondary?: string;
  email?: string;
  phones?: LabeledContactValue[];
  emails?: LabeledContactValue[];
  channels?: SocialContactEntry[];
  address?: string;
  birthday?: string;
  isPrimary?: boolean;
  notes?: string;
}

export interface Client {
  id: string;
  practiceId: string;
  type: ClientType;
  displayName: string;
  ico?: string;
  dic?: string;
  farmNumber?: string;
  billingAddress: Address;
  fieldAddress?: Address;
  gpsLat?: number;
  gpsLng?: number;
  arrivalNote?: string;
  phone: string;
  phoneSecondary?: string;
  email?: string;
  fax?: string;
  dataBoxId?: string;
  website?: string;
  bankAccount?: string;
  preferredPaymentMethod?: 'cash' | 'card' | 'qr' | 'bank_transfer';
  dueDays?: number;
  tags?: string[];
  contactPersons?: ClientContactPerson[];
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PatientCategory =
  | 'COMPANION'
  | 'EQUINE'
  | 'LIVESTOCK'
  | 'EXOTIC'
  | 'WILDLIFE';

export type EquinePassportStatus =
  | 'NOT_APPLICABLE'
  | 'FOOD_PRODUCING'
  | 'EXCLUDED_FROM_FOOD_CHAIN';

export type ExternalIdType =
  | 'CHIP'
  | 'EAR_TAG'
  | 'PASSPORT'
  | 'EQUINE_UELN'
  | 'RING'
  | 'TATTOO'
  | 'CITES'
  | 'CEP'
  | 'UEHZ'
  | 'OTHER';

export interface ExternalIdentifier {
  type: ExternalIdType;
  value: string;
  registrySyncStatus?:
    | 'not_applicable'
    | 'pending_owner_request'
    | 'synced'
    | 'manual_export_ready';
  note?: string;
}

export type AlertSeverity = 'high' | 'medium' | 'low';

export interface ClinicalAlert {
  id: string;
  severity: AlertSeverity;
  label: string;
  detail?: string;
}

export interface OwnerHistoryEntry {
  clientId: string;
  clientName: string;
  fromDate: string;
  toDate?: string;
}

export interface PatientCustomSection {
  id: string;
  title: string;
  contentHtml: string;
  updatedAt: string;
}

export interface PatientCustomTab {
  id: string;
  title: string;
  sections: PatientCustomSection[];
  createdAt: string;
}

export interface Patient {
  id: string;
  practiceId: string;
  uid: string;
  qrPayloadUrl: string;
  clientId: string;
  name: string;
  category: PatientCategory;
  isFoodProducing: boolean;
  equinePassportStatus: EquinePassportStatus;
  speciesCode: string;
  speciesName: string;
  latinName?: string;
  familyName?: string;
  itisTsn?: string;
  breed?: string;
  sex: 'M' | 'F' | 'MN' | 'FN' | 'GROUP' | 'UNKNOWN';
  birthDate?: string;
  isBirthDateApprox: boolean;
  isGroup: boolean;
  animalCount: number;
  groupOrLocationTag?: string;
  externalIds: ExternalIdentifier[];
  clinicalAlerts: ClinicalAlert[];
  tags: string[];
  husbandryNotes?: string;
  wildlifeOriginNote?: string;
  wildlifeOutcome?: string;
  ownerHistory: OwnerHistoryEntry[];
  customTabs?: PatientCustomTab[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CatalogItemType =
  | 'VISIT_FEE'
  | 'PROCEDURE'
  | 'MATERIAL'
  | 'MEDICATION'
  | 'OTHER';

export type CatalogPricingMode = 'fixed' | 'markup_pct';

export type CatalogPriceKind = 'purchase' | 'sale';

export interface CatalogPriceHistoryEntry {
  id: string;
  practiceId: string;
  catalogItemId: string;
  priceKind: CatalogPriceKind;
  effectiveDate: string;
  unitPriceNet: number;
  quantity?: number;
  supplierName?: string;
  documentRef?: string;
  batchNumber?: string;
  note?: string;
  createdAt: string;
}

export type DispensingMode =
  | 'OTC_MAIL_OK'
  | 'RX_ONLY'
  | 'VET_ADMIN_ONLY';

export interface CatalogItem {
  id: string;
  practiceId: string;
  code: string;
  name: string;
  itemType: CatalogItemType;
  unit: string;
  unitPriceNet: number;
  vatRate: 0 | 12 | 21;
  purchasePriceNet?: number;
  pricingMode?: CatalogPricingMode;
  marginPct?: number;
  supplierName?: string;
  notes?: string;
  effectiveSalePriceNet?: number;
  effectivePurchasePriceNet?: number;
  weightedAvgPurchaseNet?: number;
  priceHistoryCount?: number;
  uskvblPreparationId?: string;
  uskvblRegistrationNumber?: string;
  issueClassName?: string;
  dispensingMode?: DispensingMode;
  activeSubstance?: string;
  atcVet?: string;
  targetSpecies?: string[];
  substances?: string[];
  uskvblHolderName?: string;
  uskvblSpcUrl?: string;
  uskvblSpcExtension?: string;
  uskvblCancelledInfo?: string;
  isActive: boolean;
  updatedAt: string;
}

export interface UskvblSpcSection {
  key: string;
  title: string;
  content: string;
}

export interface UskvblSpcDetail {
  preparationId: string;
  name: string;
  registrationNumber?: string;
  holderName?: string;
  registrationDate?: string;
  targetSpecies: string[];
  substances: string[];
  atc: string[];
  cancelledInfo?: string;
  packages: Array<{
    packageCode: string;
    packageSize?: string;
    issueClassName?: string;
    packageInvalidDate?: string | null;
  }>;
  spcUrl?: string;
  spcExtension?: string;
  spcStatus: 'parsed' | 'external_only' | 'unavailable';
  spcNote?: string;
  sections: UskvblSpcSection[];
  fullText?: string;
  fetchedAt?: string;
}

export interface UskvblWikiPreparationSummary {
  preparationId: string;
  name: string;
  registrationNumber?: string;
  holderName?: string;
  targetSpecies: string[];
  substances: string[];
  atc: string[];
  cancelledInfo?: string;
}

export interface UskvblSubstanceProfile {
  name: string;
  preparationCount: number;
  activeCount: number;
  atcCodes: string[];
  targetSpecies: Array<{ species: string; count: number }>;
  holders: Array<{ name: string; count: number }>;
  coSubstances: Array<{ name: string; count: number }>;
  preparations: UskvblWikiPreparationSummary[];
}

export type CalendarLayer =
  | 'vet_work'
  | 'personal'
  | 'tasks'
  | 'team'
  | 'patient_timeline'
  | 'client_portal'
  | 'inventory_expiry'
  | 'legislation'
  | 'mailorder'
  | 'hospitalization';

export type CalendarEventKind =
  | 'field_visit'
  | 'clinic'
  | 'private'
  | 'task'
  | 'reminder'
  | 'alert';

export interface CustomCalendarDef {
  id: string;
  name: string;
  color: string;
  bg: string;
  isSystem?: boolean;
  hidden?: boolean;
}

export interface CalendarEvent {
  id: string;
  practiceId: string;
  layer: CalendarLayer | string;
  title: string;
  description?: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  clientId?: string;
  patientId?: string;
  locationId?: string;
  assignedUserId?: string;
  travelMinutesBefore?: number;
  priority?: 'urgent' | 'today' | 'normal';
  status: 'scheduled' | 'completed' | 'cancelled' | 'alert';
  eventKind?: CalendarEventKind;
  includeInRoute?: boolean;
  address?: string;
  gpsLat?: number;
  gpsLng?: number;
  isPrivate?: boolean;
  isCompleted?: boolean;
  externalUid?: string;
  syncSource?: 'vet360' | 'google' | 'ics_import';
  createdAt: string;
}

export interface GoogleCalendarSyncConfig {
  enabled: boolean;
  calendarId: string;
  direction: 'two_way' | 'export_only' | 'import_only';
  maskPrivateAsBusy: boolean;
  includePatientCalendars: boolean;
  oauthClientId?: string;
  lastSyncedAt?: string;
  feedToken: string;
}

export interface AuditLog {
  id: string;
  practiceId: string;
  actorUserId: string;
  actorName: string;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  createdAt: string;
}

export interface LineItemInput {
  catalogItemId?: string;
  code: string;
  name: string;
  itemType: CatalogItemType;
  quantity: number;
  unit: string;
  unitPriceNet: number;
  vatRate: 0 | 12 | 21;
}

export interface CalculatedLineItem extends LineItemInput {
  lineNet: number;
  lineVat: number;
  lineGross: number;
}

export interface DocumentTotals {
  items: CalculatedLineItem[];
  totalNet: number;
  totalVat: number;
  totalGross: number;
}
