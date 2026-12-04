export interface WithdrawalInput {
  visitDate: string;
  isFoodProducing: boolean;
  isOffLabel: boolean;
  offLabelJustification?: string;
  daysMeat: number;
  daysMilk: number;
  daysEggs: number;
}

export interface WithdrawalResult {
  daysMeat: number;
  daysMilk: number;
  daysEggs: number;
  endDateMeat?: string;
  endDateMilk?: string;
  endDateEggs?: string;
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * Computes legal withdrawal periods under EU Regulation 2019/6 & Czech Vet Act.
 * Off-label use in food-producing animals enforces minimum cascade periods (28/7/7).
 */
export function calculateWithdrawalDates(input: WithdrawalInput): WithdrawalResult {
  if (!input.isFoodProducing) {
    return { daysMeat: 0, daysMilk: 0, daysEggs: 0 };
  }

  let daysMeat = Math.max(0, Math.floor(input.daysMeat));
  let daysMilk = Math.max(0, Math.floor(input.daysMilk));
  let daysEggs = Math.max(0, Math.floor(input.daysEggs));

  if (input.isOffLabel) {
    if (!input.offLabelJustification?.trim()) {
      throw new Error(
        'U off-label podání léčiva potravinovému zvířeti je povinné odůvodnění kaskády.'
      );
    }
    daysMeat = Math.max(daysMeat, 28);
    daysMilk = Math.max(daysMilk, 7);
    daysEggs = Math.max(daysEggs, 7);
  }

  const visitDay = input.visitDate.slice(0, 10);

  return {
    daysMeat,
    daysMilk,
    daysEggs,
    endDateMeat: daysMeat > 0 ? addDaysIso(visitDay, daysMeat) : undefined,
    endDateMilk: daysMilk > 0 ? addDaysIso(visitDay, daysMilk) : undefined,
    endDateEggs: daysEggs > 0 ? addDaysIso(visitDay, daysEggs) : undefined,
  };
}
