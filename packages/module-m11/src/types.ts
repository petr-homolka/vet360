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
