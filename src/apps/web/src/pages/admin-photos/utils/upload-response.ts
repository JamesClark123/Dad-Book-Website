/**
 * Pure classification of the uploader's HTTP results (T051;
 * contracts/http.md upload): the JSON `code` decides before the status, a
 * 401/403/opaque redirect is a session pause (refused before the body, so
 * re-sendable), a 413 is the fixed 20 MB refusal, and anything outside the
 * JSON contract is a network pause. Stateless, so the store's engine stays
 * a thin switch.
 */

interface UploaderJson {
  readonly ok?: boolean;
  readonly code?: string;
  readonly queueSlotsFree?: number;
  readonly retryAfterSeconds?: number;
}

export type UploadOutcome =
  | { readonly kind: 'session-pause' }
  | { readonly kind: 'network-pause' }
  | { readonly kind: 'account-changed' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'busy'; readonly retryAfterMs: number }
  | { readonly kind: 'too-large' }
  | { readonly kind: 'done'; readonly queueSlotsFree: number | null }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly queueSlotsFree: number | null;
    };

export const classifyUploadResponse = async (
  response: Response,
): Promise<UploadOutcome> => {
  if (
    response.type === 'opaqueredirect' ||
    response.status === 401 ||
    response.status === 403
  ) {
    return { kind: 'session-pause' };
  }
  if (response.status === 413) {
    return { kind: 'too-large' };
  }
  let json: UploaderJson;
  try {
    json = (await response.json()) as UploaderJson;
  } catch {
    return { kind: 'network-pause' };
  }
  if (json.code === 'account-changed') {
    return { kind: 'account-changed' };
  }
  if (json.code === 'unavailable') {
    return { kind: 'unavailable' };
  }
  if (json.code === 'busy') {
    return { kind: 'busy', retryAfterMs: (json.retryAfterSeconds ?? 5) * 1_000 };
  }
  if (json.ok === true) {
    return { kind: 'done', queueSlotsFree: json.queueSlotsFree ?? null };
  }
  return {
    kind: 'refused',
    code: json.code ?? 'invalid',
    queueSlotsFree: json.queueSlotsFree ?? null,
  };
};

/** Abort reasons the store passes to the in-flight request's controller. */
export const UPLOAD_CANCELLED = 'cancelled';
export const UPLOAD_TIMED_OUT = 'timed-out';
/** Abort reason for a slot check nothing needs any more (clear, or Cancel
 * of the last unsent file); any other abort is its time limit. */
export const SLOT_CHECK_STOPPED = 'stopped';

/** A failed upload `fetch()`: the admin's Cancel, the store's timeout, or
 * (anything else) a network failure that pauses the queue. */
export const classifyUploadFailure = (
  signal: AbortSignal,
): 'cancelled' | 'timed-out' | 'network-pause' => {
  if (signal.reason === UPLOAD_CANCELLED) {
    return 'cancelled';
  }
  if (signal.reason === UPLOAD_TIMED_OUT) {
    return 'timed-out';
  }
  return 'network-pause';
};

export type SlotOutcome =
  | { readonly kind: 'stopped' }
  | { readonly kind: 'session-pause' }
  | { readonly kind: 'network-pause' }
  | { readonly kind: 'account-changed' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'slots'; readonly free: number };

export const classifySlotResponse = async (response: Response): Promise<SlotOutcome> => {
  if (
    response.type === 'opaqueredirect' ||
    response.status === 401 ||
    response.status === 403
  ) {
    return { kind: 'session-pause' };
  }
  let json: UploaderJson;
  try {
    json = (await response.json()) as UploaderJson;
  } catch {
    return { kind: 'network-pause' };
  }
  if (json.code === 'account-changed') {
    return { kind: 'account-changed' };
  }
  if (json.code === 'unavailable') {
    return { kind: 'unavailable' };
  }
  return { kind: 'slots', free: json.queueSlotsFree ?? 0 };
};

/** A failed slot-check `fetch()`: stopped by the store, or (its time limit
 * included) a network failure that pauses the queue. */
export const classifySlotFailure = (signal: AbortSignal): SlotOutcome =>
  signal.reason === SLOT_CHECK_STOPPED ? { kind: 'stopped' } : { kind: 'network-pause' };
