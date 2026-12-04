import { describe, expect, it } from 'vitest';
import { findOverdueReviews, type ClinicalVisit } from './index.js';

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
