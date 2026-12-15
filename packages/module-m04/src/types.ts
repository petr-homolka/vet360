import type { LineItemInput } from '@vet360/shared-domain';

export type DocumentType = 'receipt' | 'invoice' | 'credit_note';
export type PaymentMethod = 'cash' | 'card' | 'qr' | 'bank_transfer';
export type Eet2Status = 'pending' | 'sent' | 'error' | 'skipped_non_contact' | 'exempt';
export type BankMatchStatus = 'not_applicable' | 'unmatched' | 'matched';

export interface BillingDocument {
  id: string;
  practiceId: string;
  docType: DocumentType;
  docNumber: string;
  variableSymbol: string;
  clientId: string;
  patientId?: string;
  visitId?: string;
  items: LineItemInput[];
  totalNet: number;
  totalVat: number;
  totalGross: number;
  paymentMethod: PaymentMethod;
  isContactPayment: boolean;
  eetStatus: Eet2Status;
  eetReceiptId?: string;
  spaydQr: string;
  dueDate?: string;
  paidAt?: string;
  bankMatchStatus: BankMatchStatus;
  issuedAt: string;
}
