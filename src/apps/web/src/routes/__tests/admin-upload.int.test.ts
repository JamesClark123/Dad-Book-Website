import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  IMAGE_JOB_FAILURE_MESSAGES,
  type ImageJob,
  ImageJobError,
  ImagePool,
  MAX_UPLOAD_BYTES,
  type PoolReservation,
} from '@tms/images';
import type { DbClient, ValidatedSession } from '@tms/main-postgres';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedContent, testClient, truncateAll } from '../../test-support/db.js';
import { handlePhotoUpload, slotCheckResponse } from '../../server/photo-upload.js';
import { UploadGate } from '../../server/upload-gate.js';

let client: DbClient;
let pool: ImagePool;
let tmpRoot: string;

const admin: ValidatedSession = {
  accountId: randomUUID(),
  email: 'uploader@example.com',
  mustChangePassword: false,
};

const workerPath = join(
  import.meta.dirname,
  '../../../../../libs/images/src/worker-main.ts',
);

beforeAll(() => {
  client = testClient();
  tmpRoot = mkdtempSync(join(tmpdir(), 'tms-upload-int-'));
  pool = new ImagePool({
    workerPath,
    tmpRoot,
    execArgv: ['--import', 'tsx'],
    log: () => undefined,
  });
});

afterAll(async () => {
  await pool.close({ killRunningAfterMs: 1_000 });
  await client.sql.end({ timeout: 5 });
});

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

const JPEG_FIXTURE = join(
  import.meta.dirname,
  '../../../../web-e2e/fixtures/photos/headshot.jpg',
);

/** A 64×64 single-picture HEIC with an alpha plane (built by @tms/images' heif-builder). */
const ALPHA_HEIC_FIXTURE = join(
  import.meta.dirname,
  '../../../../web-e2e/fixtures/photos/alpha-64.heic',
);

const uploadRequest = async (
  options: {
    uploader?: boolean;
    account?: string;
    bytes?: Uint8Array;
    fetchMetadata?: Record<string, string>;
  } = {},
): Promise<Request> => {
  const body = new FormData();
  const bytes = options.bytes ?? new Uint8Array(await readFile(JPEG_FIXTURE));
  body.set('photo', new File([bytes as BlobPart], 'upload.jpg'));
  const headers: Record<string, string> = { ...options.fetchMetadata };
  if (options.uploader !== false) {
    headers['X-Requested-With'] = 'tms-uploader';
    headers['X-Upload-Account'] = options.account ?? admin.accountId;
  }
  return new Request('http://x/admin/photos/upload', { method: 'POST', body, headers });
};

const photoCount = async (): Promise<number> => {
  const [row] = await client.sql`SELECT count(*)::int AS n FROM photo`;
  return (row as { n: number }).n;
};

const jobDirsLeft = (): number =>
  readdirSync(tmpRoot).filter((name) => name.startsWith('job-')).length;

const waitForStatus = async (status: string, timeoutMs = 60_000): Promise<void> => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rows = await client.sql`SELECT status FROM photo`;
    if (rows.some((row) => (row as { status: string }).status === status)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no photo reached ${status}`);
};

describe('the upload action (T051; research R8; contracts/http.md upload)', () => {
  it('a missing or foreign X-Upload-Account is a 409 with ZERO photo rows, before the body', async () => {
    const foreign = await handlePhotoUpload(
      await uploadRequest({ account: randomUUID() }),
      { db: client.db, pool, admin },
    );
    expect(foreign.status).toBe(409);
    expect(await foreign.json()).toEqual({ ok: false, code: 'account-changed' });
    const body = new FormData();
    body.set('photo', new File([new Uint8Array(8)], 'x.jpg'));
    const missing = await handlePhotoUpload(
      new Request('http://x/admin/photos/upload', {
        method: 'POST',
        body,
        headers: { 'X-Requested-With': 'tms-uploader' },
      }),
      { db: client.db, pool, admin },
    );
    expect(missing.status).toBe(409);
    expect(await photoCount()).toBe(0);
  });

  it('an accepted uploader POST responds at once with JSON, and the row later turns ready', async () => {
    const response = await handlePhotoUpload(await uploadRequest(), {
      db: client.db,
      pool,
      admin,
    });
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      ok: boolean;
      code: string;
      photo: { id: string };
      queueSlotsFree: number;
    };
    expect(json).toMatchObject({ ok: true, code: 'accepted' });
    expect(typeof json.queueSlotsFree).toBe('number');
    // Responds before processing finishes: the row is still processing now.
    const [row] = await client.sql`SELECT status FROM photo WHERE id = ${json.photo.id}`;
    expect(['processing', 'ready']).toContain((row as { status: string }).status);
    await waitForStatus('ready');
    const versions = await client.sql`SELECT variant, is_public FROM photo_version`;
    expect(versions.length).toBeGreaterThan(2);
    const original = versions.find(
      (version) => (version as { variant: string }).variant === 'original',
    );
    expect(original).toMatchObject({ is_public: false });
  }, 120_000);

  it('a HEIC with an alpha plane carries it to the worker, whose alpha backstop then agrees', async () => {
    const heic = new Uint8Array(await readFile(ALPHA_HEIC_FIXTURE));
    const response = await handlePhotoUpload(await uploadRequest({ bytes: heic }), {
      db: client.db,
      pool,
      admin,
    });
    expect(response.status).toBe(200);
    await waitForStatus('ready');
    const [row] = await client.sql`SELECT width, original_content_type FROM photo`;
    expect(row).toMatchObject({ width: 64, original_content_type: 'image/heic' });
  }, 120_000);

  it('a type refusal leaves zero rows, no temp directory, and PRG redirects without the uploader header', async () => {
    const notAnImage = new TextEncoder().encode('just some text, not an image');
    const jsonRefusal = await handlePhotoUpload(
      await uploadRequest({ bytes: notAnImage }),
      { db: client.db, pool, admin },
    );
    expect(((await jsonRefusal.json()) as { code: string }).code).toBe('type');
    const prg = await handlePhotoUpload(
      await uploadRequest({
        bytes: notAnImage,
        uploader: false,
        fetchMetadata: { 'Sec-Fetch-Mode': 'navigate' },
      }),
      { db: client.db, pool, admin },
    );
    expect(prg.status).toBe(303);
    expect(prg.headers.get('Location')).toBe('/admin/photos?uploadError=type');
    expect(await photoCount()).toBe(0);
    expect(jobDirsLeft()).toBe(0);
  });

  it('a photo too tall and narrow for the ladder is refused too-tall at pre-flight, with zero rows', async () => {
    const tall = await sharp({
      create: { width: 1000, height: 20_000, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    const refusal = await handlePhotoUpload(
      await uploadRequest({ bytes: new Uint8Array(tall) }),
      { db: client.db, pool, admin },
    );
    expect(refusal.status).toBe(422);
    expect(await refusal.json()).toMatchObject({ ok: false, code: 'too-tall' });
    expect(await photoCount()).toBe(0);
    expect(jobDirsLeft()).toBe(0);
  });

  it('an accepted PRG POST (no Fetch Metadata at all) redirects to ?uploaded=1', async () => {
    const response = await handlePhotoUpload(await uploadRequest({ uploader: false }), {
      db: client.db,
      pool,
      admin,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/admin/photos?uploaded=1');
    await waitForStatus('ready');
  }, 120_000);

  it('a full queue answers busy 503 + Retry-After with zero rows and the temp file deleted', async () => {
    const tinyPool = new ImagePool({
      workerPath,
      tmpRoot: mkdtempSync(join(tmpdir(), 'tms-upload-busy-')),
      maxQueuedJobs: 0,
      execArgv: ['--import', 'tsx'],
      log: () => undefined,
    });
    try {
      const reservation = tinyPool.reserve(); // occupy the only slot
      expect(reservation).not.toBeNull();
      const response = await handlePhotoUpload(await uploadRequest(), {
        db: client.db,
        pool: tinyPool,
        admin,
      });
      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('5');
      const json = (await response.json()) as { code: string; retryAfterSeconds: number };
      expect(json).toMatchObject({ code: 'busy', retryAfterSeconds: 5 });
      expect(await photoCount()).toBe(0);
      reservation?.release();
    } finally {
      await tinyPool.close({ killRunningAfterMs: 500 });
    }
  });

  it('too many bodies in flight: busy 503 + Retry-After BEFORE the body, zero rows', async () => {
    const gate = new UploadGate(1);
    const held = gate.tryAcquire(); // another upload's body is arriving
    const response = await handlePhotoUpload(await uploadRequest(), {
      db: client.db,
      pool,
      admin,
      gate,
    });
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('5');
    expect(await response.json()).toMatchObject({ code: 'busy', retryAfterSeconds: 5 });
    expect(await photoCount()).toBe(0);
    expect(jobDirsLeft()).toBe(0);
    held?.release();
  });

  it('a slot taken while the body arrived is still busy after pre-flight (PRG too)', async () => {
    // The queue had room when the POST began but not once the body was in.
    const racing = Object.create(pool) as ImagePool;
    racing.reserve = () => null;
    const response = await handlePhotoUpload(await uploadRequest({ uploader: false }), {
      db: client.db,
      pool: racing,
      admin,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/admin/photos?uploadError=busy');
    expect(await photoCount()).toBe(0);
    expect(jobDirsLeft()).toBe(0);
  });

  it('a worker failure stores the fixed copy, logs the raw detail, and the job carries the accepted size', async () => {
    const started: ImageJob[] = [];
    const logged: string[] = [];
    const handedOver: Promise<unknown>[] = [];
    const failing = Object.create(pool) as ImagePool;
    failing.reserve = (): PoolReservation => ({
      start: (job) => {
        started.push(job);
        return Promise.reject(
          new ImageJobError('decode-failed', 'heif: raw /tmp/job-x detail'),
        );
      },
      // Like the real pool: the job directory goes once the continuation settles.
      handOver: (continuation) => {
        handedOver.push(
          continuation.finally(() =>
            rm(started[0]?.jobDir ?? '', { recursive: true, force: true }),
          ),
        );
      },
      release: () => undefined,
    });
    const response = await handlePhotoUpload(await uploadRequest(), {
      db: client.db,
      pool: failing,
      admin,
      log: (message) => logged.push(message),
    });
    expect(response.status).toBe(200);
    await Promise.all(handedOver);
    expect(jobDirsLeft()).toBe(0);
    const [row] = await client.sql`SELECT error FROM photo`;
    expect((row as { error: string }).error).toBe(
      IMAGE_JOB_FAILURE_MESSAGES['decode-failed'],
    );
    expect(logged.join('\n')).toContain('decode-failed: heif: raw /tmp/job-x detail');
    expect(started[0]?.accepted).toEqual({
      width: expect.any(Number),
      height: expect.any(Number),
      hasAlpha: false,
    });
  });

  it('the body permit is released once the upload is handled, refused or not', async () => {
    const gate = new UploadGate(1);
    const notAnImage = new TextEncoder().encode('not an image');
    await handlePhotoUpload(await uploadRequest({ bytes: notAnImage }), {
      db: client.db,
      pool,
      admin,
      gate,
    });
    expect(gate.inFlight).toBe(0);
    const ok = await handlePhotoUpload(await uploadRequest(), {
      db: client.db,
      pool,
      admin,
      gate,
    });
    expect(ok.status).toBe(200);
    expect(gate.inFlight).toBe(0);
    await waitForStatus('ready');
  }, 120_000);

  it('parser limits are fixed refusals, never a 500 (JSON and PRG)', async () => {
    const tooManyParts = () => {
      const body = new FormData();
      for (let index = 0; index < 9; index += 1) {
        body.set(`f${index}`, 'x');
      }
      return body;
    };
    const json = await handlePhotoUpload(
      new Request('http://x/admin/photos/upload', {
        method: 'POST',
        body: tooManyParts(),
        headers: {
          'X-Requested-With': 'tms-uploader',
          'X-Upload-Account': admin.accountId,
        },
      }),
      { db: client.db, pool, admin },
    );
    expect(json.status).toBe(422);
    expect(await json.json()).toMatchObject({ ok: false, code: 'invalid' });
    const prg = await handlePhotoUpload(
      new Request('http://x/admin/photos/upload', {
        method: 'POST',
        body: tooManyParts(),
      }),
      { db: client.db, pool, admin },
    );
    expect(prg.status).toBe(303);
    expect(prg.headers.get('Location')).toBe('/admin/photos?uploadError=invalid');
    const tooLarge = await handlePhotoUpload(
      await uploadRequest({ bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1) }),
      { db: client.db, pool, admin },
    );
    expect(tooLarge.status).toBe(422);
    expect(await tooLarge.json()).toMatchObject({ code: 'too-large' });
    expect(await photoCount()).toBe(0);
    expect(jobDirsLeft()).toBe(0);
  });

  it('the slot check needs the uploader header (404) and the right account (409)', async () => {
    const bare = slotCheckResponse(
      new Request('http://x/admin/photos/upload'),
      admin,
      pool,
    );
    expect(bare.status).toBe(404);
    const foreign = slotCheckResponse(
      new Request('http://x/admin/photos/upload', {
        headers: {
          'X-Requested-With': 'tms-uploader',
          'X-Upload-Account': randomUUID(),
        },
      }),
      admin,
      pool,
    );
    expect(foreign.status).toBe(409);
    const ok = slotCheckResponse(
      new Request('http://x/admin/photos/upload', {
        headers: {
          'X-Requested-With': 'tms-uploader',
          'X-Upload-Account': admin.accountId,
        },
      }),
      admin,
      pool,
    );
    expect(ok.status).toBe(200);
  });
});
