export interface PortalVisitPrescription {
  id: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  duration: string;
  nextReviewDate?: string;
}

export interface PortalVisit {
  id: string;
  visitNumber: string;
  patientId: string;
  clientId: string;
  visitDate: string;
  status: string;
  isSurgery: boolean;
  anamnesis: string;
  clinicalFindings: string;
  diagnosisText: string;
  therapySummary: string;
  clientInstructions: string;
  prescriptions: PortalVisitPrescription[];
}

export interface PortalVisitRequest {
  id: string;
  clientId: string;
  patientId?: string;
  preferredDate: string;
  priority: 'normal' | 'today' | 'urgent';
  reason: string;
  status: 'pending' | 'approved' | 'rescheduled' | 'rejected';
  vetNote?: string;
  scheduledStartAt?: string;
  createdAt: string;
}

export interface PortalDocumentLineItem {
  code: string;
  name: string;
  itemType: string;
  quantity: number;
  unit: string;
  unitPriceNet: number;
  vatRate: number;
}

export interface PortalDocument {
  id: string;
  docType: 'receipt' | 'invoice' | 'credit_note' | string;
  docNumber: string;
  variableSymbol: string;
  clientId: string;
  patientId?: string;
  visitId?: string;
  items: PortalDocumentLineItem[];
  totalNet: number;
  totalVat: number;
  totalGross: number;
  paymentMethod: string;
  eetStatus: string;
  spaydQr: string;
  dueDate?: string;
  paidAt?: string;
  bankMatchStatus: string;
  issuedAt: string;
}

export function formatDocTypeCz(docType: string): string {
  switch (docType) {
    case 'invoice':
      return 'Faktura';
    case 'receipt':
      return 'Účtenka';
    case 'credit_note':
      return 'Dobropis';
    default:
      return docType;
  }
}

export function formatRequestStatusCz(status: string): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
} {
  switch (status) {
    case 'approved':
      return { label: 'Schváleno', tone: 'success' };
    case 'rescheduled':
      return { label: 'Navržen jiný termín', tone: 'info' };
    case 'rejected':
      return { label: 'Zamítnuto', tone: 'danger' };
    default:
      return { label: 'Čeká na potvrzení', tone: 'warning' };
  }
}

export function formatRequestPriorityCz(priority: string): string {
  switch (priority) {
    case 'urgent':
      return 'Akutní stav';
    case 'today':
      return 'Dnes';
    default:
      return 'Běžné plánování';
  }
}

export function isCreditNoteDocument(doc: PortalDocument): boolean {
  return doc.docType === 'credit_note' || doc.totalGross <= 0;
}

export function isDocumentPaid(doc: PortalDocument): boolean {
  if (isCreditNoteDocument(doc)) return true;
  return (
    Boolean(doc.paidAt) ||
    doc.bankMatchStatus === 'matched' ||
    doc.paymentMethod === 'cash' ||
    doc.paymentMethod === 'card'
  );
}

export function formatMoneyCzk(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const hasDecimals = Math.abs(rounded - Math.round(rounded)) >= 0.005;
  return `${rounded.toLocaleString('cs-CZ', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })} Kč`;
}

export function toLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalTimeCz(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
}
