export type UserRole =
  | 'superadmin'
  | 'vet_admin'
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
  isActive: boolean;
  createdAt: string;
}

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

export type LocationType = 'mobile_van' | 'home_base' | 'clinic';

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
  email?: string;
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
  | 'MEDICATION';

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
  uskvblPreparationId?: string;
  uskvblRegistrationNumber?: string;
  issueClassName?: string;
  dispensingMode?: DispensingMode;
  activeSubstance?: string;
  atcVet?: string;
  isActive: boolean;
  updatedAt: string;
}

export type CalendarLayer =
  | 'vet_work'
  | 'team'
  | 'patient_timeline'
  | 'client_portal'
  | 'inventory_expiry'
  | 'legislation'
  | 'mailorder'
  | 'hospitalization';

export interface CalendarEvent {
  id: string;
  practiceId: string;
  layer: CalendarLayer;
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
  createdAt: string;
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
