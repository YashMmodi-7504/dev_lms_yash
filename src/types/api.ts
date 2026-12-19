/** Blueprint §4 — standard error envelope for every 4xx / 5xx response. */
export interface ApiErrorEnvelope {
  success: false;
  error_code: string;
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Success envelope. NOTE: the blueprint only fixes the error envelope.
 * We assume `{ success: true, data: T }` — confirm with the backend dev on Day 1.
 */
export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
}
