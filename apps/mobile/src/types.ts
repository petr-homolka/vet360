import type {
  CalendarEvent,
  CatalogItem,
  Client,
  LineItemInput,
  Location,
  Patient,
  Practice,
  PracticeModuleFlags,
  User,
} from '@vet360/shared-domain';

export type MobileTabId = 'today' | 'patients' | 'visit' | 'stock' | 'billing';
export type BillingSubTab = 'checkout' | 'alerts';

export interface MobileVisitPrescription {
  id: string;
  visitId: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  duration: string;
  notes?: string;
  nextReviewDate?: string;
}

export interface MobileVisit {
  id: string;
  practiceId: string;
  visitNumber: string;
  patientId: string;
  clientId: string;
  caseId?: string;
  visitDate: string;
  status: string;
  isSurgery?: boolean;
  anesthesiaNote?: string;
  anamnesis: string;
  clinicalFindings: string;
  diagnosisText: string;
  therapySummary: string;
  clientInstructions: string;
  privateNotes?: string;
  prescriptions: MobileVisitPrescription[];
  createdAt: string;
}

export interface MobileAdviceTemplate {
  id: string;
  practiceId: string | null;
  title: string;
  category: string;
  body: string;
  targetCategories?: string[];
  targetSpeciesCodes?: string[];
}

export type MobileCopilotIntent =
  | 'visit_dictation'
  | 'calendar_schedule'
  | 'open_resource'
  | 'clinical_consult';

export interface MobileCopilotMatchedPatient {
  id: string;
  uid: string;
  name: string;
  speciesCode: string;
  speciesName: string;
  category: string;
  isFoodProducing: boolean;
  clientId?: string;
  ownerName?: string;
  locality?: string;
  matchedBy: 'gps' | 'text' | 'context';
  gpsDistanceKm?: number;
  clinicalAlerts: Array<{ severity: string; label: string; detail?: string }>;
  priorVisitCount: number;
  latestVisitSummary?: string;
  priorMedications: Array<{
    medicineName: string;
    dosage: string;
    date: string;
    source: 'prescription' | 'ledger';
    activeWithdrawal?: string;
  }>;
}

export interface MobileCopilotCalendarDraft {
  title: string;
  startAt: string;
  endAt: string;
  address?: string;
  clientId?: string;
  patientId?: string;
  priority: 'urgent' | 'today' | 'normal';
  description?: string;
  savedEventId?: string;
}

export interface MobileCopilotVisitPrefill {
  patientId?: string;
  clientId?: string;
  spokenPatientName?: string;
  spokenOwnerName?: string;
  localityText?: string;
  diagnosisText: string;
  anamnesis: string;
  clinicalFindings: string;
  therapySummary: string;
  clientInstructions: string;
}

export interface MobileCopilotMatchedResource {
  kind: 'patient' | 'client' | 'visit' | 'document' | 'photo';
  id: string;
  title: string;
  subtitle: string;
  patientId?: string;
  clientId?: string;
}

export interface MobileCopilotResponse {
  source: 'gemini-live' | 'deterministic-fallback';
  intents: MobileCopilotIntent[];
  reply: string;
  matchedPatient?: MobileCopilotMatchedPatient;
  gpsContext?: {
    lat: number;
    lng: number;
    nearestClientId?: string;
    nearestClientName?: string;
    nearestDistanceKm?: number;
  };
  visitPrefill?: MobileCopilotVisitPrefill;
  calendarDraft?: MobileCopilotCalendarDraft;
  matchedResources: MobileCopilotMatchedResource[];
  alerts: Array<{
    severity: 'critical' | 'warning' | 'info';
    title: string;
    detail: string;
  }>;
  clinicalGuidance?: {
    possibleCauses: string[];
    recommendedSteps: string[];
  };
}

export interface MobileOverdueReview {
  patientId: string;
  visitId: string;
  visitNumber: string;
  medicineName: string;
  nextReviewDate: string;
}

export type InventoryCategory = 'MEDICATION' | 'MATERIAL' | 'OTHER';

export interface MobileBatch {
  id: string;
  practiceId: string;
  locationId: string;
  itemCategory: InventoryCategory;
  catalogItemId?: string;
  uskvblPreparationId?: string;
  medicationName: string;
  activeSubstance?: string;
  batchNumber: string;
  expirationDate: string;
  openedAt?: string;
  openedShelfLifeDays?: number;
  stockQty: number;
  minStockQty: number;
  unit: string;
  purchasePriceNet?: number;
  documentRef?: string;
  notes?: string;
  foodProducingAllowed: boolean;
  defaultWithdrawalDaysMeat: number;
  defaultWithdrawalDaysMilk: number;
  defaultWithdrawalDaysEggs: number;
  targetSpecies: string[];
  supplierName?: string;
  receivedAt: string;
}

export interface MobileLedgerEntry {
  id: string;
  practiceId: string;
  patientId: string;
  visitId?: string;
  batchId: string;
  medicationName: string;
  batchNumber: string;
  quantity: number;
  unit: string;
  isOffLabel: boolean;
  offLabelJustification?: string;
  withdrawalEndMeat?: string;
  withdrawalEndMilk?: string;
  withdrawalEndEggs?: string;
  recordedAt: string;
}

export interface MobileDocument {
  id: string;
  practiceId: string;
  docType: 'receipt' | 'invoice' | 'credit_note';
  docNumber: string;
  variableSymbol: string;
  clientId: string;
  patientId?: string;
  visitId?: string;
  items: LineItemInput[];
  totalNet: number;
  totalVat: number;
  totalGross: number;
  paymentMethod: 'cash' | 'card' | 'qr' | 'bank_transfer';
  isContactPayment: boolean;
  eetStatus: string;
  eetReceiptId?: string;
  spaydQr: string;
  dueDate?: string;
  paidAt?: string;
  bankMatchStatus: string;
  issuedAt: string;
}

export interface MobileCacheSnapshot {
  user?: User;
  practice?: Practice;
  modules?: PracticeModuleFlags;
  clients: Client[];
  patients: Patient[];
  locations: Location[];
  catalog: CatalogItem[];
  calendar: CalendarEvent[];
  visits: MobileVisit[];
  adviceTemplates: MobileAdviceTemplate[];
  overdueReviews: MobileOverdueReview[];
  batches: MobileBatch[];
  ledger: MobileLedgerEntry[];
  documents: MobileDocument[];
  updatedAt: string;
}

export interface QuickBillPrefill {
  clientId: string;
  patientId?: string;
  visitId?: string;
  items?: LineItemInput[];
}

export interface MobilePatientPhoto {
  id: string;
  practiceId: string;
  patientId: string;
  visitId?: string;
  caption: string;
  dataUrl: string;
  takenAt: string;
}

export interface DraftPhotoAttachment {
  key: string;
  dataUrl: string;
  caption: string;
}

export interface AresLookupResponse {
  source: string;
  ico: string;
  displayName: string;
  dic?: string;
  address: {
    street: string;
    city: string;
    zip: string;
    country: string;
  };
}

export type QueuedMobileAction =
  | {
      kind: 'calendar_note';
      payload: {
        layer: 'vet_work';
        eventKind: 'field_visit';
        title: string;
        description?: string;
        clientId?: string;
        startAt: string;
        endAt: string;
        includeInRoute: boolean;
      };
    }
  | {
      kind: 'calendar_complete';
      eventId: string;
    }
  | {
      kind: 'visit_create';
      payload: {
        patientId: string;
        diagnosisText: string;
        anamnesis: string;
        clinicalFindings: string;
        therapySummary: string;
        clientInstructions: string;
        privateNotes: string;
        locationId?: string;
        prescriptions: Array<{
          medicineName: string;
          dosage: string;
          frequency: string;
          duration: string;
          batchId?: string;
          catalogItemId?: string;
          quantity?: number;
          isOffLabel?: boolean;
          offLabelJustification?: string;
        }>;
      };
    }
  | {
      kind: 'batch_open';
      batchId: string;
      openedAt: string;
      openedShelfLifeDays: number;
    };
