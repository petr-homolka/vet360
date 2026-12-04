import type { ClinicalVisit, OverdueReviewItem } from './types.js';

/**
 * Finds patients whose medication review date has passed and who have no planned future visit.
 */
export function findOverdueReviews(
  visits: ClinicalVisit[],
  todayIso: string
): OverdueReviewItem[] {
  const today = todayIso.slice(0, 10);
  const futureVisitPatients = new Set(
    visits
      .filter((v) => v.status === 'planned' && v.visitDate.slice(0, 10) >= today)
      .map((v) => v.patientId)
  );

  const overdue: OverdueReviewItem[] = [];
  for (const v of visits) {
    if (v.status !== 'completed') continue;
    for (const rx of v.prescriptions) {
      if (
        rx.nextReviewDate &&
        rx.nextReviewDate < today &&
        !futureVisitPatients.has(v.patientId)
      ) {
        overdue.push({
          patientId: v.patientId,
          visitId: v.id,
          visitNumber: v.visitNumber,
          medicineName: rx.medicineName,
          nextReviewDate: rx.nextReviewDate,
        });
      }
    }
  }
  return overdue;
}
