/**
 * The photo upload pipeline's server side (T051; research R8;
 * contracts/http.md upload). Order: (1) session + origin were checked by
 * the admin layout's middleware and (1b) `X-Upload-Account` is compared
 * BEFORE the body is read; (1c) a full image queue or too many bodies
 * already arriving (the in-flight gate) is refused `busy` before the body
 * too; (2) the multipart body streams to `input` in a fresh per-upload
 * directory under the pool's tmpRoot (upload-body.ts — never held in
 * memory); (3) pre-flight (type, dimensions, colour, ICO, queue slot) runs
 * before any row exists — every refusal leaves ZERO photo rows and deletes
 * the temp file; (4) the `processing` row commits; (5) the job is handed to
 * the pool and the action responds AT ONCE. Only requests with the
 * uploader header get JSON; everything else gets post/redirect/get with a
 * fixed code.
 */

import { randomUUID } from 'node:crypto';
import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type ImageJob,
  ImageJobError,
  type ImagePool,
  preflight,
  type PreflightRefusalKind,
  type WorkerSuccess,
} from '@tms/images';
import {
  type Db,
  insertProcessingPhoto,
  markPhotoFailed,
  storeReadyPhoto,
  type ValidatedSession,
  type Variant,
  type VersionInput,
} from '@tms/main-postgres';
import { redirect } from 'react-router';
import { isUploaderRequest } from './store-health.js';
import { receiveUploadBody } from './upload-body.js';
import { type UploadGate, type UploadPermit, uploadGate } from './upload-gate.js';

export const UPLOAD_ACCOUNT_HEADER = 'x-upload-account';

export type UploadCode = PreflightRefusalKind | 'accepted';

export const TOO_LARGE_UPLOAD_MESSAGE =
  'This photo is larger than 20 MB, which is the maximum the site accepts. Export a smaller copy and upload that instead.';

const SHARE_BACKGROUND = '#100d08';
const BUSY_RETRY_AFTER_SECONDS = 5;

interface UploaderJson {
  readonly ok: boolean;
  readonly code: string;
  readonly photo?: { readonly id: string };
  readonly queueSlotsFree: number;
  readonly retryAfterSeconds?: number;
}

interface RefusalOptions {
  readonly status?: number;
  readonly retryAfterSeconds?: number;
}

const BUSY: RefusalOptions = { status: 503, retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS };

const uploaderJson = (
  body: UploaderJson,
  status: number,
  retryAfter?: number,
): Response =>
  Response.json(body, {
    status,
    headers: retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) },
  });

/** A refusal: JSON for the uploader, post/redirect/get with the fixed code
 * otherwise. */
const refuse = (
  wantsJson: boolean,
  pool: ImagePool,
  code: string,
  options: RefusalOptions = {},
): Response => {
  if (!wantsJson) {
    return redirect(`/admin/photos?uploadError=${code}`, { status: 303 });
  }
  return uploaderJson(
    {
      ok: false,
      code,
      queueSlotsFree: pool.slotsFree(),
      ...(options.retryAfterSeconds === undefined
        ? {}
        : { retryAfterSeconds: options.retryAfterSeconds }),
    },
    options.status ?? 422,
    options.retryAfterSeconds,
  );
};

const accepted = (wantsJson: boolean, pool: ImagePool, photoId: string): Response => {
  if (!wantsJson) {
    return redirect('/admin/photos?uploaded=1', { status: 303 });
  }
  return uploaderJson(
    {
      ok: true,
      code: 'accepted',
      photo: { id: photoId },
      queueSlotsFree: pool.slotsFree(),
    },
    200,
  );
};

/** 409 for a missing or foreign `X-Upload-Account` (fail closed), BEFORE
 * the body is read. Null when the header matches or isn't an uploader call. */
export const refuseForeignUploadAccount = (
  request: Request,
  admin: ValidatedSession,
): Response | null => {
  if (!isUploaderRequest(request)) {
    return null;
  }
  const claimed = request.headers.get(UPLOAD_ACCOUNT_HEADER);
  if (claimed === admin.accountId) {
    return null;
  }
  return Response.json({ ok: false, code: 'account-changed' }, { status: 409 });
};

/** The slot-check GET (research R8): uploader header required (404 without). */
export const slotCheckResponse = (
  request: Request,
  admin: ValidatedSession,
  pool: ImagePool,
): Response => {
  if (!isUploaderRequest(request)) {
    return new Response('Not found', { status: 404 });
  }
  const foreign = refuseForeignUploadAccount(request, admin);
  if (foreign !== null) {
    return foreign;
  }
  return Response.json({ ok: true, code: 'ok', queueSlotsFree: pool.slotsFree() });
};

/** `processing → ready`: result files read ONE at a time (research R8). */
const storeReady = async (
  db: Db,
  photoId: string,
  result: WorkerSuccess,
): Promise<void> => {
  const versions: VersionInput[] = result.derivatives.map((derivative) => ({
    variant: derivative.variant as Variant,
    contentType: derivative.contentType,
    width: derivative.width,
    height: derivative.height,
    contentHash: derivative.contentHash,
    isPublic: derivative.variant !== 'original',
    bytes: () => readFile(derivative.path),
  }));
  await storeReadyPhoto(db, {
    photoId,
    width: result.width,
    height: result.height,
    versions,
  });
};

/** Stores `error.message` as the row's error (the library shows it). For a
 * worker failure that is fixed per-kind copy; the raw library/exit text in
 * `detail` goes to the server log only. */
const markFailed = async (
  db: Db,
  photoId: string,
  error: unknown,
  log: (message: string) => void,
): Promise<void> => {
  if (error instanceof ImageJobError) {
    log(`photo ${photoId}: ${error.kind}: ${error.detail}`);
  }
  const message =
    error instanceof Error ? error.message : 'processing failed for an unknown reason';
  await markPhotoFailed(db, { photoId, error: message });
};

/** What the pre-flight accepted (size, alpha), for the worker's decode backstop. */
const acceptedSize = (checked: {
  readonly width: number | null;
  readonly height: number | null;
  readonly hasAlpha?: boolean;
}): ImageJob['accepted'] =>
  checked.width !== null && checked.height !== null
    ? {
        width: checked.width,
        height: checked.height,
        hasAlpha: checked.hasAlpha === true,
      }
    : undefined;

export interface UploadDeps {
  readonly db: Db;
  readonly pool: ImagePool;
  readonly admin: ValidatedSession;
  readonly log?: (message: string) => void;
  /** The in-flight body gate; the server's shared one by default. */
  readonly gate?: UploadGate;
}

type StartOutcome =
  | { readonly kind: 'started'; readonly photoId: string }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly options: RefusalOptions;
    };

/** Steps (3)–(5) on a file already on disk: pre-flight, reserve, commit the
 * row, hand the job over. A throw leaves nothing handed over. */
const startJob = async (
  deps: UploadDeps,
  jobDir: string,
  inputPath: string,
): Promise<StartOutcome> => {
  const { db, pool } = deps;
  const { size } = await stat(inputPath);
  const checked = await preflight({ kind: 'file', path: inputPath, sizeBytes: size });
  if (!checked.ok) {
    const options = checked.kind === 'busy' ? { status: 503 } : {};
    return { kind: 'refused', code: checked.kind, options };
  }
  const reservation = pool.reserve();
  if (reservation === null) {
    return { kind: 'refused', code: 'busy', options: BUSY };
  }
  const photoId = randomUUID();
  try {
    await insertProcessingPhoto(db, {
      id: photoId,
      contentType: checked.contentType,
      sizeBytes: size,
    });
  } catch (error) {
    reservation.release();
    throw error;
  }
  const job: ImageJob = {
    photoId,
    jobDir,
    inputPath,
    pipeline: checked.pipeline,
    contentType: checked.contentType,
    convertP3: checked.colour === 'display-p3',
    shareBackground: SHARE_BACKGROUND,
    accepted: acceptedSize(checked),
  };
  reservation.handOver(runJob(deps, reservation.start(job), photoId));
  return { kind: 'started', photoId };
};

/** The un-awaited continuation (research R8 step 10): `storeReady`'s own
 * failure falls through to `markFailed`; a failure of THAT is logged and
 * leaves the row to the sweep — no rejection is ever unhandled. */
const runJob = (
  deps: UploadDeps,
  run: Promise<WorkerSuccess>,
  photoId: string,
): Promise<void> => {
  const log = deps.log ?? ((message) => console.error(message));
  return run
    .then(
      (result) => storeReady(deps.db, photoId, result),
      (error) => markFailed(deps.db, photoId, error, log),
    )
    .catch((error) => {
      log(`photo ${photoId}: recording its outcome failed: ${String(error)}`);
    });
};

/** Steps (2)–(5) under a body permit, owning the job directory until the
 * handoff. */
const receiveAndStart = async (
  request: Request,
  deps: UploadDeps,
  wantsJson: boolean,
  permit: UploadPermit,
): Promise<Response> => {
  const jobDir = await deps.pool.createJobDir();
  const inputPath = join(jobDir, 'input');
  let handedOver = false;
  try {
    const body = await receiveUploadBody(request, inputPath);
    permit.release(); // the body is on disk (or refused): let the next one in
    if (body.kind === 'refused') {
      return refuse(wantsJson, deps.pool, body.code);
    }
    const started = await startJob(deps, jobDir, inputPath);
    if (started.kind === 'refused') {
      return refuse(wantsJson, deps.pool, started.code, started.options);
    }
    handedOver = true;
    return accepted(wantsJson, deps.pool, started.photoId);
  } finally {
    if (!handedOver) {
      await rm(jobDir, { recursive: true, force: true });
    }
  }
};

/** The POST action body (after middleware auth + origin checks). */
export const handlePhotoUpload = async (
  request: Request,
  deps: UploadDeps,
): Promise<Response> => {
  const wantsJson = isUploaderRequest(request);
  const foreign = refuseForeignUploadAccount(request, deps.admin);
  if (foreign !== null) {
    return foreign;
  }
  // (1c) Nothing could take the job, so don't read 20 MB to say so.
  if (deps.pool.slotsFree() === 0) {
    return refuse(wantsJson, deps.pool, 'busy', BUSY);
  }
  const permit = (deps.gate ?? uploadGate).tryAcquire();
  if (permit === null) {
    return refuse(wantsJson, deps.pool, 'busy', BUSY);
  }
  try {
    return await receiveAndStart(request, deps, wantsJson, permit);
  } finally {
    permit.release();
  }
};
