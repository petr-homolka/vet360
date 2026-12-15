export type RequestPriority = 'urgent' | 'today' | 'normal';
export type VisitRequestStatus = 'pending' | 'approved' | 'rescheduled' | 'rejected';

export interface BusinessHours {
  dayOfWeek: number; // 1 = Monday .. 7 = Sunday
  isOpen: boolean;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
}

export interface UnavailableDate {
  id: string;
  practiceId: string;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface VisitRequest {
  id: string;
  practiceId: string;
  clientId: string;
  patientId?: string;
  preferredDate: string;
  priority: RequestPriority;
  reason: string;
  status: VisitRequestStatus;
  vetNote?: string;
  scheduledStartAt?: string;
  createdAt: string;
}

export interface RouteStopInput {
  id: string;
  label: string;
  lat: number;
  lng: number;
  clientId?: string;
  stableGroupKey?: string;
  stopType?: 'client' | 'private';
  eventId?: string;
  address?: string;
  scheduledTime?: string;
  visitDurationMinutes?: number;
  scheduledPatientIds?: string[];
}

export interface OptimizedRouteStop extends RouteStopInput {
  order: number;
  distanceKmFromPrev: number;
  distanceFromBaseKm?: number;
  travelMinutesFromPrev: number;
  sharedFeeFactor: number;
}

export interface RouteAlternative {
  id: string;
  label: string;
  totalKm: number;
  totalMinutes: number;
  returnKm?: number;
  returnMinutes?: number;
  trafficMinutes: number;
  geometry: Array<[number, number]>;
}

export interface RouteOptimizationResult {
  source: 'osrm-live' | 'haversine-offline';
  totalKm: number;
  totalMinutes: number;
  returnKm?: number;
  returnMinutes?: number;
  trafficMinutes?: number;
  trafficLevel?: 'low' | 'moderate' | 'heavy';
  geometry?: Array<[number, number]>;
  alternatives?: RouteAlternative[];
  stops: OptimizedRouteStop[];
}
