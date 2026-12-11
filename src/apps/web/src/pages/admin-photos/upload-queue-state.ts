/**
 * The upload store's STATE layer (T051): the snapshot fields, subscriber
 * plumbing, the beforeunload registration, pause/settle transitions, the
 * account-identity rule (notes (a)/(f)), per-file Cancel, and the
 * visibility-aware waits (which wake early on a clear or a pause). A pause
 * exists only while a file is unsent or in flight: one that would outlive
 * the last such file (it settled, or was cancelled) is dropped, since
 * Resume would have nothing to send. The
 * transfer engine (run/sendFile/checkSlot) subclasses this in
 * upload-queue-store.ts; everything protected here is its contract.
 */

import {
  EMPTY_QUEUE_SNAPSHOT,
  MAX_UPLOAD_BYTES_CLIENT,
  type PauseKind,
  QUEUE_TIMING,
  type QueueFileEntry,
  type QueueFileState,
  type QueueSnapshot,
  queueBeforeUnload as onBeforeUnload,
  queueSleep as sleep,
  SESSION_PAUSE_MESSAGE,
  UPLOAD_ERROR_MESSAGES,
  waitingCount,
} from './upload-queue-model.js';
import { SLOT_CHECK_STOPPED, UPLOAD_CANCELLED } from './utils/upload-response.js';

type Listener = () => void;
type SettledListener = () => void;

export interface InternalFile extends QueueFileEntry {
  readonly file: File | null;
}

export abstract class UploadQueueState {
  protected files: InternalFile[] = [];
  protected accountId: string | null = null;
  protected paused = false;
  protected pauseKind: PauseKind = null;
  protected pauseMessage: string | null = null;
  protected busyWaiting = false;
  protected showBusyMessage = false;
  protected notice: string | null = null;
  protected enqueueSeq = 0;
  protected queueSlotsFree: number | null = null;
  protected generation = 0;
  protected nextId = 1;
  protected running = false;
  protected abortController: AbortController | null = null;
  /** The file the in-flight request is sending (`abortController`'s). */
  protected inFlightId: number | null = null;
  /** The slot-check GET in flight, if any (aborted by clear and by Cancel
   * of the last unsent file). */
  protected slotCheckController: AbortController | null = null;
  protected visibleBusyWaitMs = 0;
  private snapshot: QueueSnapshot = EMPTY_QUEUE_SNAPSHOT;
  private readonly listeners = new Set<Listener>();
  private readonly settledListeners = new Set<SettledListener>();
  private beforeUnloadRegistered = false;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  onSettled = (listener: SettledListener): (() => void) => {
    this.settledListeners.add(listener);
    return () => this.settledListeners.delete(listener);
  };

  getSnapshot = (): QueueSnapshot => this.snapshot;

  protected emit(): void {
    this.snapshot = {
      files: this.files.map(({ file: _file, ...entry }) => entry),
      accountId: this.accountId,
      paused: this.paused,
      pauseKind: this.pauseKind,
      pauseMessage: this.pauseMessage,
      busyWaiting: this.busyWaiting,
      showBusyMessage: this.showBusyMessage,
      notice: this.notice,
      enqueueSeq: this.enqueueSeq,
    };
    this.syncBeforeUnload();
    for (const listener of this.listeners) {
      listener();
    }
  }

  protected emitSettled(): void {
    for (const listener of this.settledListeners) {
      listener();
    }
  }

  protected hasUnfinished(): boolean {
    return this.files.some(
      (entry) => entry.state === 'waiting' || entry.state === 'uploading',
    );
  }

  protected hasWaiting(): boolean {
    return this.files.some((entry) => entry.state === 'waiting');
  }

  /** Nothing left to send or in flight: Resume would do nothing, so a
   * pause (and its message) would only show "0 waiting (paused)". */
  private dropPauseWhenIdle(): void {
    if (this.paused && !this.hasUnfinished()) {
      this.paused = false;
      this.pauseKind = null;
      this.pauseMessage = null;
    }
  }

  private syncBeforeUnload(): void {
    const wanted = this.hasUnfinished();
    if (wanted === this.beforeUnloadRegistered || typeof window === 'undefined') {
      return;
    }
    if (wanted) {
      window.addEventListener('beforeunload', onBeforeUnload);
    } else {
      window.removeEventListener('beforeunload', onBeforeUnload);
    }
    this.beforeUnloadRegistered = wanted;
  }

  /** Note (f)'s id rule, shared by enqueue and observeAdmin. */
  protected adoptAccount(adminId: string): void {
    if (this.accountId === adminId) {
      return;
    }
    if (this.accountId !== null && this.hasUnfinished()) {
      return; // note (a): one id per store while the old admin's work remains
    }
    // A different admin with nothing of the old admin's left to send: drop
    // the previous account's settled entries, the pause, and its message.
    this.files = [];
    this.paused = false;
    this.pauseKind = null;
    this.pauseMessage = null;
    this.accountId = adminId;
  }

  observeAdmin(adminId: string): void {
    const before = this.snapshot;
    this.adoptAccount(adminId);
    if (
      before.accountId !== this.accountId ||
      before.paused !== this.paused ||
      before.files.length !== this.files.length
    ) {
      this.emit();
    }
  }

  enqueue(files: readonly File[], adminId: string): void {
    this.adoptAccount(adminId);
    this.notice = null;
    this.enqueueSeq += 1;
    for (const file of files) {
      if (file.size > MAX_UPLOAD_BYTES_CLIENT) {
        this.files.push({
          id: this.nextId++,
          name: file.name,
          state: 'refused',
          message: UPLOAD_ERROR_MESSAGES['too-large'] as string,
          file: null,
        });
        continue;
      }
      this.files.push({
        id: this.nextId++,
        name: file.name,
        state: 'waiting',
        message: null,
        file,
      });
    }
    this.emit();
    void this.run();
  }

  resume(): void {
    if (!this.paused) {
      return;
    }
    this.paused = false;
    this.pauseKind = null;
    this.pauseMessage = null;
    this.emit();
    void this.run();
  }

  /** The sign-in page mounts for a signed-out visitor: stop the NEXT send
   * (the in-flight request's result still applies when it lands). */
  pauseForSignIn(): void {
    // Nothing left to send: no pause (the store now survives sign-in, and
    // a pause over settled entries would only show "0 waiting (paused)").
    if (this.paused || !this.hasUnfinished()) {
      return;
    }
    this.paused = true;
    this.pauseKind = 'session';
    this.pauseMessage = SESSION_PAUSE_MESSAGE;
    this.emit();
  }

  /** Per-file Cancel: an unsent file leaves the queue; the file in flight
   * has its request aborted and settles as "may already be uploaded" (the
   * server may have taken it), and the queue moves on. Settled entries are
   * not cancellable. */
  cancel(id: number): void {
    const entry = this.files.find((candidate) => candidate.id === id);
    if (entry?.state === 'waiting') {
      this.files = this.files.filter((candidate) => candidate.id !== id);
      this.stopWhenIdle();
      this.emit();
      return;
    }
    if (entry?.state === 'uploading' && this.inFlightId === id) {
      this.abortController?.abort(UPLOAD_CANCELLED);
    }
  }

  /** The last unsent file was cancelled: a slot check has no file to
   * answer for, and a pause has nothing to resume. */
  private stopWhenIdle(): void {
    if (!this.hasUnfinished()) {
      this.slotCheckController?.abort(SLOT_CHECK_STOPPED);
    }
    this.dropPauseWhenIdle();
  }

  clear(notice: string | null): void {
    this.generation += 1;
    this.abortController?.abort();
    this.abortController = null;
    this.slotCheckController?.abort(SLOT_CHECK_STOPPED);
    this.slotCheckController = null;
    this.inFlightId = null;
    this.files = [];
    this.paused = false;
    this.pauseKind = null;
    this.pauseMessage = null;
    this.busyWaiting = false;
    this.showBusyMessage = false;
    this.notice = notice;
    this.queueSlotsFree = null;
    this.visibleBusyWaitMs = 0;
    this.emit();
  }

  waitingCount(): number {
    return waitingCount({ files: this.files });
  }

  protected pause(kind: Exclude<PauseKind, null>, message: string): void {
    if (!this.hasUnfinished()) {
      return; // e.g. the batch's last file failed: nothing for Resume to send
    }
    this.paused = true;
    this.pauseKind = kind;
    this.pauseMessage = message;
    this.emit();
  }

  protected settle(
    entry: InternalFile,
    state: QueueFileState,
    message: string | null,
  ): void {
    const index = this.files.findIndex((candidate) => candidate.id === entry.id);
    if (index !== -1) {
      this.files[index] = { ...entry, state, message, file: null };
    }
    this.dropPauseWhenIdle();
    this.emit();
    this.emitSettled();
  }

  /** True while the run that started at `generation` may keep going. */
  protected stillRunning(generation: number): boolean {
    return generation === this.generation && !this.paused;
  }

  /** Waits `ms` of VISIBLE time; wakes early when the queue is cleared
   * (generation change) or paused, so neither leaves a loop asleep. */
  protected async sleepVisible(
    ms: number,
    countBusy: boolean,
    generation: number,
  ): Promise<void> {
    let remaining = ms;
    while (remaining > 0 && this.stillRunning(generation)) {
      const step = Math.min(QUEUE_TIMING.sleepStepMs, remaining);
      await sleep(step);
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        remaining -= step;
        if (countBusy) {
          this.visibleBusyWaitMs += step;
          if (
            this.visibleBusyWaitMs >= QUEUE_TIMING.busyVisibleLimitMs &&
            !this.showBusyMessage
          ) {
            this.showBusyMessage = true;
            this.emit();
          }
        }
      }
    }
  }

  /** The transfer engine (upload-queue-store.ts). */
  protected abstract run(): Promise<void>;
}
