/**
 * The upload store's transfer ENGINE (T051; research R8): the serial run
 * loop — slot-gate, send, classify, transition — over the protected state
 * in upload-queue-state.ts. Each send has an overall time limit sized to
 * the file; a send that hits it, or that the admin cancels, settles as
 * "may already be uploaded" and the queue moves on. Each slot check has
 * its own controller and time limit too: one that hangs becomes a network
 * pause, and a clear (or Cancel of the last unsent file) aborts it. A run
 * that a clear stranded (files enqueued while the old loop was asleep)
 * restarts itself.
 */

import {
  ACCOUNT_CHANGED_NOTICE,
  CANCELLED_MESSAGE,
  MAY_BE_UPLOADED_MESSAGE,
  NETWORK_PAUSE_MESSAGE,
  QUEUE_TIMING,
  SESSION_PAUSE_MESSAGE,
  TIMED_OUT_MESSAGE,
  UNAVAILABLE_PAUSE_MESSAGE,
  UPLOAD_ERROR_MESSAGES,
  uploadErrorMessage,
  uploadTimeoutMs,
} from './upload-queue-model.js';
import { type InternalFile, UploadQueueState } from './upload-queue-state.js';
import {
  classifySlotFailure,
  classifySlotResponse,
  classifyUploadFailure,
  classifyUploadResponse,
  type SlotOutcome,
  UPLOAD_TIMED_OUT,
  type UploadOutcome,
} from './utils/upload-response.js';

type SendOutcome = UploadOutcome | { readonly kind: 'cancelled' | 'timed-out' };

const INVALID_MESSAGE = UPLOAD_ERROR_MESSAGES.invalid as string;

export class UploadQueueStore extends UploadQueueState {
  protected async checkSlot(generation: number): Promise<boolean> {
    const outcome = await this.fetchSlot();
    if (generation !== this.generation) {
      return false;
    }
    switch (outcome.kind) {
      case 'stopped':
        return false;
      case 'session-pause':
        this.pause('session', SESSION_PAUSE_MESSAGE);
        return false;
      case 'network-pause':
        this.pause('network', NETWORK_PAUSE_MESSAGE);
        return false;
      case 'account-changed':
        this.clear(ACCOUNT_CHANGED_NOTICE);
        return false;
      case 'unavailable':
        this.pause('unavailable', UNAVAILABLE_PAUSE_MESSAGE);
        return false;
      default:
        this.queueSlotsFree = outcome.free;
        return outcome.free > 0;
    }
  }

  /** One slot-check GET under its own controller (clear, Cancel of the
   * last unsent file) and time limit, so a hung request can't hold the
   * run loop — and with it every later enqueue — forever. */
  private async fetchSlot(): Promise<SlotOutcome> {
    const controller = new AbortController();
    this.slotCheckController = controller;
    const timer = setTimeout(() => controller.abort(), QUEUE_TIMING.slotCheckTimeoutMs);
    try {
      const response = await fetch('/admin/photos/upload', {
        headers: this.uploaderHeaders(),
        redirect: 'manual',
        signal: controller.signal,
      });
      return await classifySlotResponse(response);
    } catch {
      return classifySlotFailure(controller.signal);
    } finally {
      clearTimeout(timer);
      if (this.slotCheckController === controller) {
        this.slotCheckController = null;
      }
    }
  }

  private uploaderHeaders(): Record<string, string> {
    return {
      'X-Requested-With': 'tms-uploader',
      'X-Upload-Account': this.accountId ?? '',
    };
  }

  protected async run(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    const generation = this.generation;
    try {
      while (this.stillRunning(generation)) {
        const next = this.files.find((entry) => entry.state === 'waiting');
        if (next === undefined || next.file === null) {
          break;
        }
        if (!(await this.waitForSlot(generation))) {
          break;
        }
        this.busyWaiting = false;
        await this.sendFile(next, generation);
      }
    } finally {
      this.running = false;
      this.busyWaiting = false;
      if (generation === this.generation) {
        this.emit();
      }
      this.restartIfStranded();
    }
  }

  /** A clear during this run's wait, followed by an enqueue that found the
   * loop still running, leaves waiting files nobody would send. */
  private restartIfStranded(): void {
    if (!this.paused && this.files.some((entry) => entry.state === 'waiting')) {
      void this.run();
    }
  }

  /** Slot gate: before the first file and whenever the last response
   * showed zero free slots, while there is still a file to send. False
   * when the run should stop. */
  private async waitForSlot(generation: number): Promise<boolean> {
    while (
      this.stillRunning(generation) &&
      this.hasWaiting() &&
      (this.queueSlotsFree === null || this.queueSlotsFree === 0)
    ) {
      this.busyWaiting = true;
      this.emit();
      if (await this.checkSlot(generation)) {
        break;
      }
      await this.sleepVisible(QUEUE_TIMING.slotCheckMs, true, generation);
    }
    return this.stillRunning(generation);
  }

  private async sendFile(entry: InternalFile, generation: number): Promise<void> {
    const index = this.files.findIndex((candidate) => candidate.id === entry.id);
    if (index === -1 || entry.file === null) {
      return; // cancelled while the loop waited for a slot
    }
    this.files[index] = { ...entry, state: 'uploading' };
    this.emit();
    const outcome = await this.post(entry, entry.file);
    if (generation !== this.generation) {
      return; // cleared mid-flight; the new queue is not ours to touch
    }
    await this.apply(entry, outcome, generation);
  }

  /** One upload request under its own controller (Cancel, clear) and the
   * overall time limit. */
  private async post(entry: InternalFile, file: File): Promise<SendOutcome> {
    const controller = new AbortController();
    this.abortController = controller;
    this.inFlightId = entry.id;
    const timer = setTimeout(
      () => controller.abort(UPLOAD_TIMED_OUT),
      uploadTimeoutMs(file.size),
    );
    const body = new FormData();
    body.set('photo', file, entry.name);
    try {
      const response = await fetch('/admin/photos/upload', {
        method: 'POST',
        body,
        headers: this.uploaderHeaders(),
        redirect: 'manual',
        signal: controller.signal,
      });
      return await classifyUploadResponse(response);
    } catch {
      return { kind: classifyUploadFailure(controller.signal) };
    } finally {
      clearTimeout(timer);
      if (this.abortController === controller) {
        this.abortController = null;
        this.inFlightId = null;
      }
    }
  }

  private async apply(
    entry: InternalFile,
    outcome: SendOutcome,
    generation: number,
  ): Promise<void> {
    switch (outcome.kind) {
      case 'session-pause':
        // Refused before the body was read: safe to re-send on Resume.
        this.requeue(entry);
        this.pause('session', SESSION_PAUSE_MESSAGE);
        return;
      case 'network-pause':
        this.settle(entry, 'maybe-uploaded', MAY_BE_UPLOADED_MESSAGE);
        this.pause('network', NETWORK_PAUSE_MESSAGE);
        return;
      case 'cancelled':
        this.settle(entry, 'maybe-uploaded', CANCELLED_MESSAGE);
        return;
      case 'timed-out':
        this.settle(entry, 'maybe-uploaded', TIMED_OUT_MESSAGE);
        return;
      case 'too-large':
        this.settle(entry, 'refused', UPLOAD_ERROR_MESSAGES['too-large'] as string);
        return;
      case 'account-changed':
        this.clear(ACCOUNT_CHANGED_NOTICE);
        return;
      case 'unavailable':
        this.requeue(entry);
        this.pause('unavailable', UNAVAILABLE_PAUSE_MESSAGE);
        return;
      case 'busy':
        await this.waitOutBusy(entry, outcome.retryAfterMs, generation);
        return;
      case 'done':
        this.queueSlotsFree = outcome.queueSlotsFree ?? this.queueSlotsFree;
        this.visibleBusyWaitMs = 0;
        this.showBusyMessage = false;
        this.settle(entry, 'done', null);
        return;
      default:
        this.queueSlotsFree = outcome.queueSlotsFree ?? this.queueSlotsFree;
        this.settle(
          entry,
          'refused',
          uploadErrorMessage(outcome.code) ?? INVALID_MESSAGE,
        );
    }
  }

  /** `busy`: back into the queue, then wait `retryAfter` — but never start
   * that wait while paused (note (d)); Resume's slot check covers it. */
  private async waitOutBusy(
    entry: InternalFile,
    retryAfterMs: number,
    generation: number,
  ): Promise<void> {
    this.requeue(entry);
    this.queueSlotsFree = 0;
    if (this.paused) {
      return;
    }
    this.busyWaiting = true;
    this.emit();
    await this.sleepVisible(retryAfterMs, true, generation);
  }

  private requeue(entry: InternalFile): void {
    const index = this.files.findIndex((candidate) => candidate.id === entry.id);
    if (index !== -1) {
      this.files[index] = { ...entry, state: 'waiting' };
      this.emit();
    }
  }
}
