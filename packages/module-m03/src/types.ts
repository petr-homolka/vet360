export interface MedicationBatch {
  id: string;
  practiceId: string;
  locationId: string;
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
  foodProducingAllowed: boolean;
  defaultWithdrawalDaysMeat: number;
  defaultWithdrawalDaysMilk: number;
  defaultWithdrawalDaysEggs: number;
  targetSpecies: string[];
  supplierName?: string;
  receivedAt: string;
}

export interface StockMovement {
  id: string;
  practiceId: string;
  batchId: string;
  movementType: 'receipt' | 'transfer' | 'dispensation' | 'write_off';
  fromLocationId?: string;
  toLocationId?: string;
  quantity: number;
  note?: string;
  createdAt: string;
}

export interface MedicationLedgerEntry {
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
