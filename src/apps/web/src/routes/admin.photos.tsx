/**
 * `/admin/photos` (T051): the library route. The loader runs the staleness
 * sweep with the pool's live ids, lists photos with admin thumbnails and
 * usage (one query each for all photos' versions and uses), and returns
 * `pollWhileProcessing`; the component revalidates every 2 s while that is
 * true AND the tab is visible, renders the `?uploaded`/`?uploadError`
 * banner from mount state and then drops both parameters with a replace
 * navigation, and wires the queue store and the page's intents (alt text,
 * removal, per-file Cancel, and the in-app "Sign in again" navigation).
 */

import {
  listPhotos,
  listVersionsForPhotos,
  type PhotoListing,
  photoUsageForPhotos,
  pollWhileProcessing as pollFlag,
  sweepStaleProcessing,
  type VersionListing,
} from '@tms/main-postgres';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useRevalidator, useRouteLoaderData } from 'react-router';
import { useNavigateIntent } from '../hooks/use-router-intents.js';
import { useUploadQueue } from '../hooks/use-upload-queue.js';
import {
  AdminPhotosPage,
  type LibraryPhoto,
} from '../pages/admin-photos/admin-photos-page.js';
import { postPhotoAction } from '../pages/admin-photos/utils/photo-action-request.js';
import { getAdmin, getServer } from '../server/app-context.js';
import { adminPhotoPath } from '../server/photo-urls.js';
import type { Route } from './+types/admin.photos';

export const meta: Route.MetaFunction = () => [{ title: 'Photo library' }];

const libraryPhoto = (
  row: PhotoListing,
  versions: readonly VersionListing[],
  uses: readonly string[],
): LibraryPhoto => {
  const thumb = versions.find((version) => version.variant === 'w320') ?? null;
  return {
    id: row.id,
    status: row.status,
    altText: row.altText,
    width: row.width,
    error: row.error,
    thumbnail: thumb === null ? null : adminPhotoPath(row.id, thumb),
    uses,
  };
};

export const loader = async ({ request, context }: Route.LoaderArgs) => {
  getAdmin(context);
  const { client, pool } = getServer(context);
  const liveIds = pool.activeIds();
  await sweepStaleProcessing(client.db, liveIds);
  const rows = await listPhotos(client.db);
  const ids = rows.map((row) => row.id);
  const [versionsByPhoto, usesByPhoto] = await Promise.all([
    listVersionsForPhotos(client.db, ids),
    photoUsageForPhotos(client.db, ids),
  ]);
  const url = new URL(request.url);
  return {
    photos: rows.map((row) =>
      libraryPhoto(row, versionsByPhoto.get(row.id) ?? [], usesByPhoto.get(row.id) ?? []),
    ),
    pollWhileProcessing: await pollFlag(client.db, liveIds),
    uploaded: url.searchParams.get('uploaded') === '1',
    uploadError: url.searchParams.get('uploadError'),
  };
};

const bannerFrom = (
  uploaded: boolean,
  uploadError: string | null,
): { kind: 'uploaded' | 'error'; code: string } | null => {
  if (uploaded) {
    return { kind: 'uploaded', code: 'uploaded' };
  }
  if (uploadError !== null) {
    return { kind: 'error', code: uploadError };
  }
  return null;
};

const usePolling = (active: boolean, revalidate: () => void): void => {
  useEffect(() => {
    if (!active) {
      return;
    }
    const tick = () => {
      if (document.visibilityState === 'visible') {
        revalidate();
      }
    };
    const interval = setInterval(tick, 2_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [active, revalidate]);
};

export default function AdminPhotosRoute({ loaderData }: Route.ComponentProps) {
  const adminData = useRouteLoaderData('routes/admin') as { adminId: string };
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const onNavigate = useNavigateIntent();
  const revalidate = useCallback(() => {
    void revalidator.revalidate();
  }, [revalidator.revalidate]);
  const queue = useUploadQueue(revalidate);
  // The banner renders from state read once at mount (implement note (b)),
  // so dropping the parameters doesn't also remove it; the next enqueue does.
  const [banner, setBanner] = useState(() =>
    bannerFrom(loaderData.uploaded, loaderData.uploadError),
  );
  const [bannerSeq] = useState(queue.snapshot.enqueueSeq);
  useEffect(() => {
    if (loaderData.uploaded || loaderData.uploadError !== null) {
      void navigate('/admin/photos', { replace: true });
    }
  }, [loaderData.uploaded, loaderData.uploadError, navigate]);
  const shownBanner = queue.snapshot.enqueueSeq === bannerSeq ? banner : null;
  useEffect(() => {
    if (queue.snapshot.enqueueSeq !== bannerSeq) {
      setBanner(null);
    }
  }, [queue.snapshot.enqueueSeq, bannerSeq]);
  usePolling(loaderData.pollWhileProcessing, revalidate);
  const onAltText = useCallback(
    async (photoId: string, altText: string) => {
      const outcome = await postPhotoAction(photoId, { intent: 'alt-text', altText });
      revalidate();
      return outcome;
    },
    [revalidate],
  );
  const onRemove = useCallback(
    async (photoId: string) => {
      const outcome = await postPhotoAction(photoId, { intent: 'remove' });
      revalidate();
      return outcome;
    },
    [revalidate],
  );
  return (
    <AdminPhotosPage
      photos={loaderData.photos}
      pollWhileProcessing={loaderData.pollWhileProcessing}
      snapshot={queue.snapshot}
      adminId={adminData.adminId}
      banner={shownBanner}
      onFilesChosen={(files) => queue.enqueue(files, adminData.adminId)}
      onResume={queue.resume}
      onCancelUpload={queue.cancel}
      onNavigate={onNavigate}
      onAltText={onAltText}
      onRemove={onRemove}
    />
  );
}
