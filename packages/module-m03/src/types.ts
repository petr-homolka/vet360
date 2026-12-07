export type InventoryCategory = 'MEDICATION' | 'MATERIAL' | 'OTHER';

export interface MedicationBatch {
  id: string;
  practiceId: string;
  locationId: string;
  itemCategory?: InventoryCategory;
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
  isActive?: boolean;
  foodProducingAllowed: boolean;
  defaultWithdrawalDaysMeat: number;
  defaultWithdrawalDaysMilk: number;
  defaultWithdrawalDaysEggs: number;
  targetSpecies: string[];
  substances?: string[];
  uskvblRegistrationNumber?: string;
  uskvblHolderName?: string;
  uskvblSpcUrl?: string;
  uskvblSpcExtension?: string;
  uskvblCancelledInfo?: string;
  supplierName?: string;
  receivedAt: string;
}

export interface StockMovement {
  id: string;
  practiceId: string;
  batchId: string;
  movementType: 'receipt' | 'transfer' | 'dispensation' | 'write_off' | 'adjustment';
  fromLocationId?: string;
  toLocationId?: string;
  quantity: number;
  unitCostNet?: number;
  documentRef?: string;
  actorName?: string;
  medicationName?: string;
  batchNumber?: string;
  unit?: string;
  itemCategory?: InventoryCategory;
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
