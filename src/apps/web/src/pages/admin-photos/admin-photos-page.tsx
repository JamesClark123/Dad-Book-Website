/**
 * AdminPhotosPage: the photo library (T051; FR-016). Each photo shows its
 * status (`processing` / `ready` / `failed_upload` with its error /
 * `remove_failed`), width (so admins know which uses a narrow image can
 * fill), where it is used, inline alt-text editing (clear-protected while
 * in use, FR-016d), and removal/retry. Failed photos are marked and never
 * selectable. Removing a ready or processing photo asks first
 * (RemovePhotoView); "Retry removal" is one click. The route supplies the
 * action callbacks, the queue snapshot and the navigation intent; this page
 * is presentation and stays routing-agnostic.
 */

import { Button, Input, Label } from '@tms/components-react';
import { useState } from 'react';
import type { NavigateIntent } from '../../views/in-app-link.js';
import { RemovePhotoView } from './remove-photo-view.js';
import type { QueueSnapshot } from './upload-queue.js';
import { UploaderView } from './uploader-view.js';
import { usePhotoAction } from './use-photo-action.js';

export interface LibraryPhoto {
  readonly id: string;
  readonly status: 'processing' | 'ready' | 'failed_upload' | 'remove_failed';
  readonly altText: string | null;
  readonly width: number | null;
  readonly error: string | null;
  readonly thumbnail: string | null;
  readonly uses: readonly string[];
}

export interface PhotoActionOutcome {
  readonly ok: boolean;
  readonly message?: string;
}

export interface AdminPhotosPageProps {
  readonly photos: readonly LibraryPhoto[];
  readonly pollWhileProcessing: boolean;
  readonly snapshot: QueueSnapshot;
  readonly adminId: string;
  readonly banner: { readonly kind: 'uploaded' | 'error'; readonly code: string } | null;
  readonly onFilesChosen: (files: readonly File[]) => void;
  readonly onResume: () => void;
  readonly onCancelUpload: (id: number) => void;
  readonly onNavigate?: NavigateIntent;
  readonly onAltText: (photoId: string, altText: string) => Promise<PhotoActionOutcome>;
  readonly onRemove: (photoId: string) => Promise<PhotoActionOutcome>;
}

const STATUS_LABELS: Record<LibraryPhoto['status'], string> = {
  processing: 'Processing…',
  ready: 'Ready',
  failed_upload: 'Upload failed',
  remove_failed: 'Removal failed',
};

const PhotoRow = ({
  photo,
  onAltText,
  onRemove,
}: {
  readonly photo: LibraryPhoto;
  readonly onAltText: AdminPhotosPageProps['onAltText'];
  readonly onRemove: AdminPhotosPageProps['onRemove'];
}) => {
  const [altText, setAltText] = useState(photo.altText ?? '');
  const { busy, message, run } = usePhotoAction();
  const selectable = photo.status === 'ready';
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-3">
        {photo.thumbnail !== null ? (
          <img
            src={photo.thumbnail}
            alt={photo.altText ?? ''}
            width={64}
            height={64}
            className="h-16 w-16 rounded object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-16 w-16 items-center justify-center rounded bg-muted text-muted-foreground text-xs"
          >
            {photo.status === 'processing' ? '…' : '—'}
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
          <span className={selectable ? 'text-foreground' : 'text-muted-foreground'}>
            {STATUS_LABELS[photo.status]}
            {photo.width !== null && ` · ${photo.width}px wide`}
            {!selectable && ' · not selectable'}
          </span>
          {photo.error !== null && (
            <span className="text-destructive">{photo.error}</span>
          )}
          {photo.uses.length > 0 && (
            <span className="text-muted-foreground">
              In use as {photo.uses.join(', ')}
            </span>
          )}
        </div>
        <RemovePhotoView
          status={photo.status}
          disabled={busy}
          onRemove={() => run(() => onRemove(photo.id))}
        />
      </div>
      {photo.status === 'ready' && (
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => onAltText(photo.id, altText));
          }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label htmlFor={`alt-${photo.id}`}>Alt text (needed for page uses)</Label>
            <Input
              id={`alt-${photo.id}`}
              value={altText}
              onChange={(event) => setAltText(event.currentTarget.value)}
            />
          </div>
          <Button type="submit" variant="outline" size="sm" disabled={busy}>
            Save alt text
          </Button>
        </form>
      )}
      {message !== null && (
        <p role="alert" className="text-destructive text-sm">
          {message}
        </p>
      )}
    </li>
  );
};

export const AdminPhotosPage = ({
  photos,
  pollWhileProcessing,
  snapshot,
  adminId,
  banner,
  onFilesChosen,
  onResume,
  onCancelUpload,
  onNavigate,
  onAltText,
  onRemove,
}: AdminPhotosPageProps) => (
  <div className="flex flex-col gap-8">
    <h1 className="font-semibold text-2xl text-foreground">Photo library</h1>
    <UploaderView
      snapshot={snapshot}
      adminId={adminId}
      onFilesChosen={onFilesChosen}
      onResume={onResume}
      onCancel={onCancelUpload}
      onNavigate={onNavigate}
      banner={banner}
    />
    {pollWhileProcessing && (
      <p role="status" className="text-muted-foreground text-sm">
        Photos are processing — this list updates on its own.
      </p>
    )}
    <ul aria-label="Photos" className="flex flex-col gap-3">
      {photos.map((photo) => (
        <PhotoRow
          key={photo.id}
          photo={photo}
          onAltText={onAltText}
          onRemove={onRemove}
        />
      ))}
    </ul>
    {photos.length === 0 && (
      <p className="text-muted-foreground text-sm">No photos uploaded yet.</p>
    )}
  </div>
);
