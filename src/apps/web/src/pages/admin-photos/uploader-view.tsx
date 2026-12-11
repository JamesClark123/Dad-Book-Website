/**
 * UploaderView: the photo library's upload surface (T051) — the multi-file
 * input ("Maximum 20 MB" always visible, FR-016b), the pending list from
 * the module-level queue store with a per-file Cancel on unsent and
 * uploading files, the busy/waiting line, the pause banner with Resume
 * (shown through `pauseVisibleFor`) and, for a session pause, an in-app
 * "Sign in again" link (raised as `onNavigate` so the queue survives), and
 * the account-changed notice. Pure presentation over the store snapshot;
 * unknown banner codes are never reflected.
 */

import { Button, Input, Label } from '@tms/components-react';
import { InAppLink, type NavigateIntent } from '../../views/in-app-link.js';
import {
  pauseVisibleFor,
  type QueueFileEntry,
  type QueueSnapshot,
  UPLOAD_ERROR_MESSAGES,
  uploadErrorMessage,
  waitingCount,
} from './upload-queue.js';

export interface UploaderViewProps {
  readonly snapshot: QueueSnapshot;
  readonly adminId: string;
  readonly onFilesChosen: (files: readonly File[]) => void;
  readonly onResume: () => void;
  /** Per-file Cancel (unsent or uploading files only). */
  readonly onCancel: (id: number) => void;
  /** "Sign in again"; omitted → a full document load. */
  readonly onNavigate?: NavigateIntent;
  /** The post/redirect/get banner (?uploaded / ?uploadError), mount state. */
  readonly banner: { readonly kind: 'uploaded' | 'error'; readonly code: string } | null;
}

const fileLine = (entry: QueueFileEntry): string => {
  switch (entry.state) {
    case 'waiting':
      return `${entry.name} — waiting`;
    case 'uploading':
      return `${entry.name} — uploading…`;
    case 'done':
      return `${entry.name} — uploaded`;
    case 'maybe-uploaded':
      return `${entry.name} — ${entry.message ?? ''}`;
    default:
      return `${entry.name} — ${entry.message ?? 'refused'}`;
  }
};

const bannerMessageOf = (banner: UploaderViewProps['banner']): string | null => {
  if (banner === null) {
    return null;
  }
  if (banner.kind === 'uploaded') {
    return 'Photo uploaded — it appears below while it processes.';
  }
  return uploadErrorMessage(banner.code);
};

const isCancellable = (entry: QueueFileEntry): boolean =>
  entry.state === 'waiting' || entry.state === 'uploading';

const QueueFileRow = ({
  entry,
  onCancel,
}: {
  readonly entry: QueueFileEntry;
  readonly onCancel: (id: number) => void;
}) => (
  <li
    className={
      entry.state === 'refused' || entry.state === 'maybe-uploaded'
        ? 'flex items-center justify-between gap-2 text-destructive text-sm'
        : 'flex items-center justify-between gap-2 text-muted-foreground text-sm'
    }
  >
    <span className="min-w-0 break-words">{fileLine(entry)}</span>
    {isCancellable(entry) && (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Cancel ${entry.name}`}
        onClick={() => onCancel(entry.id)}
      >
        Cancel
      </Button>
    )}
  </li>
);

export const UploaderView = ({
  snapshot,
  adminId,
  onFilesChosen,
  onResume,
  onCancel,
  onNavigate,
  banner,
}: UploaderViewProps) => {
  const waiting = waitingCount(snapshot);
  const pauseShown = pauseVisibleFor(snapshot, adminId);
  const bannerMessage = bannerMessageOf(banner);
  return (
    <section aria-label="Upload photos" className="flex flex-col gap-3">
      {banner !== null && bannerMessage !== null && (
        <p
          role="status"
          className={
            banner.kind === 'uploaded'
              ? 'text-primary text-sm'
              : 'text-destructive text-sm'
          }
        >
          {bannerMessage}
        </p>
      )}
      {snapshot.notice !== null && (
        <p role="alert" className="text-destructive text-sm">
          {snapshot.notice}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="photo-upload">Add photos (maximum 20 MB each)</Label>
        <Input
          id="photo-upload"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.ico"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            if (files.length > 0) {
              onFilesChosen(files);
            }
          }}
        />
        <noscript>
          <form
            method="post"
            action="/admin/photos/upload"
            encType="multipart/form-data"
            className="flex items-end gap-2"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="photo-upload-nojs">Upload one photo (maximum 20 MB)</Label>
              <Input id="photo-upload-nojs" type="file" name="photo" />
            </div>
            <Button type="submit">Upload</Button>
          </form>
          <p className="text-muted-foreground text-sm">
            Refresh the page to see processing photos update.
          </p>
        </noscript>
      </div>
      {pauseShown && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-md border border-destructive p-3 text-sm"
        >
          <span>
            {snapshot.pauseMessage}
            {snapshot.pauseKind === 'session' && (
              <>
                {' '}
                <InAppLink
                  className="text-primary underline underline-offset-4"
                  href="/admin/sign-in"
                  onNavigate={onNavigate}
                >
                  Sign in again
                </InAppLink>
              </>
            )}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={onResume}>
            Resume
          </Button>
        </div>
      )}
      {!pauseShown && snapshot.busyWaiting && waiting > 0 && (
        <p role="status" className="text-muted-foreground text-sm">
          Waiting for the server… ({waiting} photo{waiting === 1 ? '' : 's'} left)
          {snapshot.showBusyMessage && <> — {UPLOAD_ERROR_MESSAGES.busy}</>}
        </p>
      )}
      {snapshot.files.length > 0 && (
        <ul aria-label="Upload queue" className="flex flex-col gap-1">
          {snapshot.files.map((entry) => (
            <QueueFileRow key={entry.id} entry={entry} onCancel={onCancel} />
          ))}
        </ul>
      )}
    </section>
  );
};
