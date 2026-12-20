/**
 * The in-flight upload gate (T051; contracts/http.md upload step 1c): a
 * counting semaphore over upload BODIES being received. The upload action
 * takes a permit before it reads a byte of the body and releases it once
 * the body is on disk (or refused), so concurrent bodies — each up to
 * 20 MB of temp disk and parser buffers — are bounded no matter how many
 * admins or tabs upload at once. Refused callers get `busy` (503 +
 * Retry-After), which the uploader already waits out and retries.
 */

/** Two bodies at a time: one per admin tab in the common case. */
export const MAX_UPLOAD_BODIES_IN_FLIGHT = 2;

export class UploadGate {
  #inFlight = 0;

  constructor(readonly limit: number = MAX_UPLOAD_BODIES_IN_FLIGHT) {}

  get inFlight(): number {
    return this.#inFlight;
  }

  /** A permit, or null when `limit` bodies are already being received. */
  tryAcquire(): UploadPermit | null {
    if (this.#inFlight >= this.limit) {
      return null;
    }
    this.#inFlight += 1;
    return new UploadPermit(this);
  }

  /** Called by `UploadPermit.release` only. */
  returnPermit(): void {
    this.#inFlight -= 1;
  }
}

/** One body's permit; releasing twice is a no-op. */
export class UploadPermit {
  #released = false;

  constructor(private readonly gate: UploadGate) {}

  release(): void {
    if (this.#released) {
      return;
    }
    this.#released = true;
    this.gate.returnPermit();
  }
}

/** The server's one gate (the upload action's default). */
export const uploadGate = new UploadGate();
