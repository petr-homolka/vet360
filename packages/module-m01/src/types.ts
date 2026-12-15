export type VisitStatus =
  | 'planned'
  | 'completed'
  | 'cancelled'
  | 'no_show_wasted_trip';

export interface ClinicalCase {
  id: string;
  practiceId: string;
  patientId: string;
  title: string;
  status: 'open' | 'resolved';
  openedAt: string;
}

export interface VisitPrescription {
  id: string;
  visitId: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  duration: string;
  notes?: string;
  nextReviewDate?: string;
  batchId?: string;
  quantity?: number;
  isOffLabel?: boolean;
  offLabelJustification?: string;
}

export interface ClinicalVisit {
  id: string;
  practiceId: string;
  visitNumber: string;
  patientId: string;
  clientId: string;
  caseId?: string;
  visitDate: string;
  status: VisitStatus;
  isSurgery: boolean;
  anesthesiaNote?: string;
  anamnesis: string;
  clinicalFindings: string;
  diagnosisText: string;
  therapySummary: string;
  clientInstructions: string;
  privateNotes?: string;
  prescriptions: VisitPrescription[];
  createdAt: string;
}

export interface AdviceTemplate {
  id: string;
  practiceId: string | null; // null = platform-level default template
  title: string;
  category: string;
  body: string;
  targetCategories?: string[];
  targetSpeciesCodes?: string[];
}

export interface PatientPhoto {
  id: string;
  practiceId: string;
  patientId: string;
  visitId?: string;
  caption: string;
  dataUrl: string;
  takenAt: string;
}

export interface OverdueReviewItem {
  patientId: string;
  visitId: string;
  visitNumber: string;
  medicineName: string;
  nextReviewDate: string;
}
