/**
 * RemovePhotoView: a library row's removal control (FR-016). Removing a
 * `ready` or `processing` photo deletes every version, the private
 * original included, with no undo — so it first asks in an AlertDialog
 * ("Remove this photo? This can't be undone."), and only the dialog's
 * confirm raises `onRemove`; Cancel (or Escape) closes it without a
 * request. "Retry removal" (`remove_failed`) and removing a failed upload
 * stay one click. `disabled` while the row's previous action is running.
 */

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  buttonVariants,
} from '@tms/components-react';
import type { LibraryPhoto } from './admin-photos-page.js';

export interface RemovePhotoViewProps {
  readonly status: LibraryPhoto['status'];
  readonly disabled: boolean;
  readonly onRemove: () => void;
}

const needsConfirmation = (status: LibraryPhoto['status']): boolean =>
  status === 'ready' || status === 'processing';

export const RemovePhotoView = ({ status, disabled, onRemove }: RemovePhotoViewProps) => {
  if (!needsConfirmation(status)) {
    return (
      <Button
        type="button"
        variant="destructive"
        size="sm"
        disabled={disabled}
        onClick={onRemove}
      >
        {status === 'remove_failed' ? 'Retry removal' : 'Remove'}
      </Button>
    );
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="destructive" size="sm" disabled={disabled}>
          Remove
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this photo?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes every version of it, including the original you uploaded. This
            can’t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
          <AlertDialogAction
            type="button"
            className={buttonVariants({ variant: 'destructive' })}
            onClick={onRemove}
          >
            Remove photo
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
