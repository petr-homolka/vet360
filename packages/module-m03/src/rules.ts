import {
  addDaysIso,
  calculateWithdrawalDates,
  findSpeciesByCode,
  type WithdrawalResult,
} from '@vet360/shared-domain';
import type { MedicationBatch } from './types.js';

export function getOpenedVialExpiry(batch: MedicationBatch): string | undefined {
  if (!batch.openedAt || !batch.openedShelfLifeDays || batch.openedShelfLifeDays <= 0) {
    return undefined;
  }
  return addDaysIso(batch.openedAt.slice(0, 10), batch.openedShelfLifeDays);
}

export function isBatchExpired(batch: MedicationBatch, onDateIso: string): boolean {
  const day = onDateIso.slice(0, 10);
  if (batch.expirationDate < day) return true;
  const openedExp = getOpenedVialExpiry(batch);
  if (openedExp && openedExp < day) return true;
  return false;
}

export function detectAutoOffLabel(
  speciesCode: string,
  batchTargetSpecies: string[]
): boolean {
  if (batchTargetSpecies.length === 0) return false;
  const spec = findSpeciesByCode(speciesCode);
  if (!spec || spec.uskvblTargetNames.length === 0) return true;
  const lowerTargets = batchTargetSpecies.map((t) => t.toLowerCase());
  return !spec.uskvblTargetNames.some((alias) => lowerTargets.includes(alias.toLowerCase()));
}

export function validateDispensation(params: {
  batch: MedicationBatch;
  quantity: number;
  onDateIso: string;
  isFoodProducing: boolean;
  speciesCode: string;
  isOffLabel?: boolean;
  offLabelJustification?: string;
}): { effectiveOffLabel: boolean; withdrawals: WithdrawalResult } {
  const { batch, quantity, onDateIso, isFoodProducing } = params;
  const day = onDateIso.slice(0, 10);

  if (batch.expirationDate < day) {
    throw new Error(
      `Šarže ${batch.batchNumber} (${batch.medicationName}) expirovala ${batch.expirationDate} a je blokována pro výdej.`
    );
  }
  const openedExp = getOpenedVialExpiry(batch);
  if (openedExp && openedExp < day) {
    throw new Error(
      `Otevřená lahvička ${batch.batchNumber} (${batch.medicationName}) překročila dobu použitelnosti po otevření (${openedExp}).`
    );
  }
  if (isFoodProducing && !batch.foodProducingAllowed) {
    throw new Error(
      `Přípravek ${batch.medicationName} není povolen pro potravinová zvířata.`
    );
  }
  if (quantity <= 0 || batch.stockQty < quantity) {
    throw new Error(
      `Nedostatečné množství na skladě pro ${batch.medicationName} (skladem ${batch.stockQty} ${batch.unit}).`
    );
  }

  const autoOffLabel = detectAutoOffLabel(params.speciesCode, batch.targetSpecies);
  const effectiveOffLabel = Boolean(params.isOffLabel || autoOffLabel);

  const withdrawals = calculateWithdrawalDates({
    visitDate: day,
    isFoodProducing,
    isOffLabel: effectiveOffLabel,
    offLabelJustification: params.offLabelJustification,
    daysMeat: batch.defaultWithdrawalDaysMeat,
    daysMilk: batch.defaultWithdrawalDaysMilk,
    daysEggs: batch.defaultWithdrawalDaysEggs,
  });

  return { effectiveOffLabel, withdrawals };
}
