export interface ExtractedVisitDraft {
  source: 'gemini-live' | 'deterministic-fallback';
  anamnesis: string;
  clinicalFindings: string;
  diagnosisText: string;
  therapySummary: string;
  clientInstructions: string;
  suggestedBatchNumber?: string;
  suggestedMedicationName?: string;
  suggestedQuantity?: number;
  suggestedVisitFeeCode?: string;
  warnings: string[];
}

export interface ScannedStockIntakeItem {
  medicationQuery: string;
  matchedUskvblName?: string;
  matchedUskvblId?: string;
  registrationNumber?: string;
  batchNumber: string;
  expirationDate: string;
  quantity: number;
  unit: string;
  confidenceNote: string;
}

export interface ExternalRecordIngestion {
  patientHint?: string;
  extractedAllergies: string[];
  chronicConditions: string[];
  structuredTimelineSummary: string;
}

export interface ClinicalAdviceResponse {
  differentialDiagnoses: string[];
  speciesSafetyAlerts: string[];
  recommendedObservationHours: number;
  references: Array<{ title: string; source: string; url: string }>;
}

export type CopilotIntent =
  | 'visit_dictation'
  | 'calendar_schedule'
  | 'open_resource'
  | 'clinical_consult';

export interface CopilotMatchedPatientInfo {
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

export interface CopilotCalendarDraft {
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

export interface CopilotVisitPrefill {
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
  suggestedMedicationQuery?: string;
  suggestedQuantity?: number;
}

export interface CopilotMatchedResource {
  kind: 'patient' | 'client' | 'visit' | 'document' | 'photo';
  id: string;
  title: string;
  subtitle: string;
  patientId?: string;
  clientId?: string;
}

export interface CopilotAlertItem {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
}

export interface CopilotClinicalGuidance {
  possibleCauses: string[];
  recommendedSteps: string[];
}

export interface CopilotRequest {
  message: string;
  gpsLat?: number;
  gpsLng?: number;
  patientId?: string;
  clientId?: string;
  executeCalendar?: boolean;
}

export interface CopilotResponse {
  source: 'gemini-live' | 'deterministic-fallback';
  intents: CopilotIntent[];
  reply: string;
  matchedPatient?: CopilotMatchedPatientInfo;
  gpsContext?: {
    lat: number;
    lng: number;
    nearestClientId?: string;
    nearestClientName?: string;
    nearestDistanceKm?: number;
  };
  visitPrefill?: CopilotVisitPrefill;
  calendarDraft?: CopilotCalendarDraft;
  matchedResources: CopilotMatchedResource[];
  alerts: CopilotAlertItem[];
  clinicalGuidance?: CopilotClinicalGuidance;
}
