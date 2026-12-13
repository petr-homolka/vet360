import { describe, expect, it } from 'vitest';
import type { Patient } from '@vet360/shared-domain';
import {
  buildClinicalReportHtml,
  buildFoodAnimalTreatmentRecordHtml,
  calculateVetDosage,
  findOverdueReviews,
  getDiagnosisSuggestions,
  getRecommendedMedicationPlan,
  type ClinicalVisit,
} from './index.js';

describe('module-m01 overdue medication review detection', () => {
  it('flags overdue medication reviews only when no future visit is scheduled', () => {
    const visits: ClinicalVisit[] = [
      {
        id: 'v1',
        practiceId: 'prac_jana',
        visitNumber: 'NAV-2026-0001',
        patientId: 'pat_1',
        clientId: 'cli_1',
        visitDate: '2026-11-20T10:00:00Z',
        status: 'completed',
        isSurgery: false,
        anamnesis: '',
        clinicalFindings: '',
        diagnosisText: 'Otitis',
        therapySummary: '',
        clientInstructions: '',
        prescriptions: [
          {
            id: 'rx1',
            visitId: 'v1',
            medicineName: 'Kapky do uší',
            dosage: '3 kapky',
            frequency: '2x denně',
            duration: '7 dní',
            nextReviewDate: '2026-11-27',
          },
        ],
        createdAt: '2026-11-20T10:00:00Z',
      },
      {
        id: 'v2',
        practiceId: 'prac_jana',
        visitNumber: 'NAV-2026-0002',
        patientId: 'pat_3',
        clientId: 'cli_2',
        visitDate: '2026-11-20T12:00:00Z',
        status: 'completed',
        isSurgery: false,
        anamnesis: '',
        clinicalFindings: '',
        diagnosisText: 'Kolika',
        therapySummary: '',
        clientInstructions: '',
        prescriptions: [
          {
            id: 'rx2',
            visitId: 'v2',
            medicineName: 'Buscopan',
            dosage: '10 ml',
            frequency: '1x',
            duration: '1 den',
            nextReviewDate: '2026-11-25',
          },
        ],
        createdAt: '2026-11-20T12:00:00Z',
      },
      {
        id: 'v3',
        practiceId: 'prac_jana',
        visitNumber: 'NAV-2026-0003',
        patientId: 'pat_3',
        clientId: 'cli_2',
        visitDate: '2026-12-10T09:00:00Z',
        status: 'planned',
        isSurgery: false,
        anamnesis: '',
        clinicalFindings: '',
        diagnosisText: 'Kontrola koliky',
        therapySummary: '',
        clientInstructions: '',
        prescriptions: [],
        createdAt: '2026-12-01T10:00:00Z',
      },
    ];

    const overdue = findOverdueReviews(visits, '2026-12-04');
    expect(overdue).toHaveLength(1);
    expect(overdue[0].patientId).toBe('pat_1');
  });
});

describe('module-m01 species-aware clinical presets', () => {
  const horse: Patient = {
    id: 'pat_h',
    practiceId: 'prac_1',
    uid: 'VET-KON-1',
    qrPayloadUrl: '',
    clientId: 'cli_1',
    name: 'Bety',
    category: 'EQUINE',
    isFoodProducing: false,
    equinePassportStatus: 'EXCLUDED_FROM_FOOD_CHAIN',
    speciesCode: 'KUN',
    speciesName: 'Kůň domácí',
    sex: 'F',
    isBirthDateApprox: false,
    isGroup: false,
    animalCount: 1,
    externalIds: [],
    clinicalAlerts: [],
    tags: [],
    ownerHistory: [],
    isActive: true,
    createdAt: '',
    updatedAt: '',
  };

  const cat: Patient = {
    ...horse,
    id: 'pat_c',
    uid: 'VET-KOC-1',
    name: 'Míca',
    category: 'COMPANION',
    speciesCode: 'KOC',
    speciesName: 'Kočka domácí',
  };

  it('recommends species-specific dosage plans when determinable', () => {
    const buscopanHorse = getRecommendedMedicationPlan('Buscopan compositum', [], horse);
    expect(buscopanHorse).not.toBeNull();
    expect(buscopanHorse?.doseQty).toBe('20');
    expect(buscopanHorse?.doseUnit).toBe('ml');
    expect(buscopanHorse?.freq).toBe('jednorázově');

    const meloxCat = getRecommendedMedicationPlan('Meloxidyl 0,5 mg/ml', ['meloxikam'], cat);
    expect(meloxCat).not.toBeNull();
    expect(meloxCat?.doseQty).toBe('0.5');
    expect(meloxCat?.durQty).toBe('5');
  });

  it('returns null for unknown medicines instead of guessing', () => {
    expect(getRecommendedMedicationPlan('Neznámý experimentální přípravek', [], horse)).toBeNull();
  });

  it('prioritizes diagnosis suggestions matching patient category', () => {
    const suggestions = getDiagnosisSuggestions(horse, []);
    expect(suggestions[0].label).toContain('Kolika');
    expect(suggestions[0].badge).toBe('Doporučeno');
  });

  it('calculates mg/kg dosages safely and flags max-dose overflow', () => {
    const ok = calculateVetDosage({
      weightKg: 36,
      doseMgPerKg: 0.2,
      concentrationMgPerUnit: 5,
      unitLabel: 'ml',
      maxSafeDoseMgPerKg: 0.3,
    });
    expect(ok.valid).toBe(true);
    expect(ok.totalMg).toBe(7.2);
    expect(ok.roundedUnits).toBe(1.44);
    expect(ok.exceedsMaxSafeDose).toBe(false);

    const overdose = calculateVetDosage({
      weightKg: 4,
      doseMgPerKg: 0.8,
      concentrationMgPerUnit: 5,
      unitLabel: 'ml',
      maxSafeDoseMgPerKg: 0.3,
    });
    expect(overdose.exceedsMaxSafeDose).toBe(true);
    expect(overdose.warning).toContain('0.3 mg/kg');

    const tbl = calculateVetDosage({
      weightKg: 15,
      doseMgPerKg: 12.5,
      concentrationMgPerUnit: 250,
      unitLabel: 'tbl',
    });
    expect(tbl.roundedUnits).toBe(0.75);
  });

  it('builds escaped A4 clinical and SVS food-animal HTML print reports', () => {
    const reportHtml = buildClinicalReportHtml({
      practiceName: 'Praxe <Test>',
      patient: horse,
      visit: {
        visitNumber: 'NAV-2026-00010',
        visitDate: '2026-12-10T10:00:00Z',
        status: 'completed',
        diagnosisText: 'Kolika <acute>',
        clientInstructions: 'Klidový režim',
      },
    });
    expect(reportHtml).toContain('Praxe &lt;Test&gt;');
    expect(reportHtml).toContain('Kolika &lt;acute&gt;');

    const svsHtml = buildFoodAnimalTreatmentRecordHtml({
      practiceName: 'Vet360',
      patient: { ...horse, isFoodProducing: true },
      visit: {
        visitNumber: 'NAV-2026-00011',
        visitDate: '2026-12-10T10:00:00Z',
        status: 'completed',
      },
    });
    expect(svsHtml).toContain('344/2008 Sb.');
    expect(svsHtml).toContain('SVS ČR');
  });
});
