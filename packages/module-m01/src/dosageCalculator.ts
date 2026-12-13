export interface VetDrugDosagePreset {
  id: string;
  name: string;
  defaultDoseMgPerKg: number;
  maxSafeDoseMgPerKg: number;
  concentrationMgPerUnit: number;
  unitLabel: 'ml' | 'tbl' | 'mg';
  note: string;
}

export const VET_DRUG_DOSAGE_PRESETS: VetDrugDosagePreset[] = [
  {
    id: 'meloxicam_inj',
    name: 'Meloxicam 5 mg/ml inj. (pes/kočka)',
    defaultDoseMgPerKg: 0.2,
    maxSafeDoseMgPerKg: 0.3,
    concentrationMgPerUnit: 5,
    unitLabel: 'ml',
    note: 'Úvodní dávka 0,2 mg/kg s.c./i.v., udržovací 0,1 mg/kg po 24 h.',
  },
  {
    id: 'amox_clav_tbl',
    name: 'Synulox / Amoxicilin+klav. 250 mg tbl.',
    defaultDoseMgPerKg: 12.5,
    maxSafeDoseMgPerKg: 25,
    concentrationMgPerUnit: 250,
    unitLabel: 'tbl',
    note: 'Standardně 12,5 mg/kg p.o. každých 12 hodin.',
  },
  {
    id: 'enrofloxacin_50',
    name: 'Enroxil / Enrofloxacin 50 mg/ml inj.',
    defaultDoseMgPerKg: 5,
    maxSafeDoseMgPerKg: 10,
    concentrationMgPerUnit: 50,
    unitLabel: 'ml',
    note: 'U koček nepřekračovat 5 mg/kg/den (riziko retinopatie).',
  },
  {
    id: 'maropitant_10',
    name: 'Cerenia / Maropitant 10 mg/ml inj.',
    defaultDoseMgPerKg: 1,
    maxSafeDoseMgPerKg: 2,
    concentrationMgPerUnit: 10,
    unitLabel: 'ml',
    note: 'Antiemetikum 1 mg/kg s.c. nebo pomalu i.v. 1× denně.',
  },
  {
    id: 'butorfanol_10',
    name: 'Torbugesic / Butorfanol 10 mg/ml inj.',
    defaultDoseMgPerKg: 0.2,
    maxSafeDoseMgPerKg: 0.4,
    concentrationMgPerUnit: 10,
    unitLabel: 'ml',
    note: 'Analgezie / sedace 0,1–0,4 mg/kg (návyková látka — zapsat do knihy!).',
  },
  {
    id: 'ketamin_100',
    name: 'Narketan / Ketamin 100 mg/ml inj.',
    defaultDoseMgPerKg: 5,
    maxSafeDoseMgPerKg: 15,
    concentrationMgPerUnit: 100,
    unitLabel: 'ml',
    note: 'Kombinační anestezie 2–10 mg/kg dle druhu (návyková látka — zapsat do knihy!).',
  },
  {
    id: 'buscopan_equine',
    name: 'Buscopan compositum (metamizol 500 mg/ml, kůň)',
    defaultDoseMgPerKg: 25,
    maxSafeDoseMgPerKg: 50,
    concentrationMgPerUnit: 500,
    unitLabel: 'ml',
    note: 'Spasmolytikum u koliky koní 20–30 ml pomalu i.v. na 500 kg koně.',
  },
];

export interface DosageCalcInput {
  weightKg: number;
  doseMgPerKg: number;
  concentrationMgPerUnit: number;
  unitLabel: string;
  maxSafeDoseMgPerKg?: number;
}

export interface DosageCalcResult {
  valid: boolean;
  totalMg: number;
  volumeOrUnits: number;
  roundedUnits: number;
  unitLabel: string;
  exceedsMaxSafeDose: boolean;
  warning?: string;
}

export function calculateVetDosage(input: DosageCalcInput): DosageCalcResult {
  const { weightKg, doseMgPerKg, concentrationMgPerUnit, unitLabel, maxSafeDoseMgPerKg } = input;
  if (
    !Number.isFinite(weightKg) ||
    !Number.isFinite(doseMgPerKg) ||
    !Number.isFinite(concentrationMgPerUnit) ||
    weightKg <= 0 ||
    doseMgPerKg <= 0 ||
    concentrationMgPerUnit <= 0
  ) {
    return {
      valid: false,
      totalMg: 0,
      volumeOrUnits: 0,
      roundedUnits: 0,
      unitLabel,
      exceedsMaxSafeDose: false,
    };
  }

  const totalMg = Math.round(weightKg * doseMgPerKg * 100) / 100;
  const volumeOrUnits = totalMg / concentrationMgPerUnit;
  const roundedUnits =
    unitLabel === 'tbl'
      ? Math.round(volumeOrUnits * 4) / 4 // quarter tablet rounding
      : Math.round(volumeOrUnits * 100) / 100;
  const exceedsMaxSafeDose =
    typeof maxSafeDoseMgPerKg === 'number' && maxSafeDoseMgPerKg > 0 && doseMgPerKg > maxSafeDoseMgPerKg;

  return {
    valid: true,
    totalMg,
    volumeOrUnits,
    roundedUnits,
    unitLabel,
    exceedsMaxSafeDose,
    warning: exceedsMaxSafeDose
      ? `Pozor: zadaná dávka (${doseMgPerKg} mg/kg) překračuje doporučené maximum (${maxSafeDoseMgPerKg} mg/kg)!`
      : undefined,
  };
}
