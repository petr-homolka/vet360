import type { LineItemInput } from '@vet360/shared-domain';

export type TabletTabId = 'card' | 'soap' | 'history' | 'photos' | 'consent' | 'billing';

export interface TabletVisitPrescription {
  id: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  duration: string;
  nextReviewDate?: string;
}

export interface TabletVisit {
  id: string;
  visitNumber: string;
  patientId: string;
  clientId: string;
  visitDate: string;
  status: string;
  isSurgery?: boolean;
  anamnesis: string;
  clinicalFindings: string;
  diagnosisText: string;
  therapySummary: string;
  clientInstructions: string;
  privateNotes?: string;
  prescriptions: TabletVisitPrescription[];
}

export interface TabletAdviceTemplate {
  id: string;
  practiceId: string | null;
  title: string;
  category: string;
  body: string;
  targetCategories?: string[];
  targetSpeciesCodes?: string[];
}

export interface TabletBatch {
  id: string;
  medicationName: string;
  batchNumber: string;
  expirationDate: string;
  stockQty: number;
  unit: string;
  foodProducingAllowed?: boolean;
  locationName?: string;
  catalogItemId?: string;
}

export interface TabletIssuedDocument {
  id: string;
  docType: string;
  docNumber: string;
  variableSymbol: string;
  totalGross: number;
  paymentMethod: string;
  spaydQr: string;
  issuedAt: string;
  items: LineItemInput[];
}

export type TabletConsentType = 'procedure' | 'offlabel' | 'instructions';

export const CONSENT_TYPE_LABELS: Record<TabletConsentType, string> = {
  procedure: 'Souhlas se zákrokem / anestezií',
  offlabel: 'Souhlas s off-label podáním / ochrannou lhůtou',
  instructions: 'Potvrzení převzetí léčby a pokynů',
};
