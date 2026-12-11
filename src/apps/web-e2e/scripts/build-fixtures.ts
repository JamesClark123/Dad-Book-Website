/**
 * Builds `fixtures/generated/content.sql` (T028): runs the checked-in
 * fixture photos through the REAL `@tms/images` pipeline (the TypeScript
 * worker via tsx) and emits the photo rows, version rows, blobs, and the
 * content updates that reference them — so the E2E stack's content went
 * through the same pipeline production uploads do. Local-target only; the
 * global setup applies the SQL through the compose project.
 */

import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImagePool, type WorkerSuccess } from '@tms/images';

const here = dirname(fileURLToPath(import.meta.url));
const photosDir = join(here, '..', 'fixtures', 'photos');
const outDir = join(here, '..', 'fixtures', 'generated');
const workerPath = join(
  here,
  '..',
  '..',
  '..',
  'libs',
  'images',
  'src',
  'worker-main.ts',
);

const pool = new ImagePool({
  workerPath,
  tmpRoot: mkdtempSync(join(tmpdir(), 'tms-e2e-fixtures-')),
  execArgv: ['--import', 'tsx'],
});

const literal = (value: string): string => `'${value.replaceAll("'", "''")}'`;

const processPhoto = async (
  file: string,
  photoId: string,
  altText: string,
): Promise<{ sql: string; result: WorkerSuccess }> => {
  const sourcePath = join(photosDir, file);
  const reservation = pool.reserve();
  if (reservation === null) {
    throw new Error('fixture pool refused a reservation');
  }
  const jobDir = await pool.createJobDir();
  const inputPath = join(jobDir, 'input');
  copyFileSync(sourcePath, inputPath);
  const result = await reservation.start({
    photoId,
    jobDir,
    inputPath,
    pipeline: 'raster',
    contentType: 'image/jpeg',
    convertP3: false,
    shareBackground: '#100d08',
  });
  const sizeBytes = statSync(sourcePath).size;
  const statements: string[] = [
    `INSERT INTO photo (id, status, alt_text, original_content_type, original_size_bytes, width, height)
     VALUES ('${photoId}', 'ready', ${literal(altText)}, 'image/jpeg', ${sizeBytes}, ${result.width}, ${result.height});`,
  ];
  // The worker's derivatives include the metadata-stripped `original`,
  // which is NEVER public (FR-011a; the schema enforces it).
  for (const derivative of result.derivatives) {
    const bytes = readFileSync(derivative.path);
    const isPublic = derivative.variant !== 'original';
    statements.push(
      `INSERT INTO photo_version (photo_id, variant, content_type, width, height, content_hash, is_public)
       VALUES ('${photoId}', '${derivative.variant}', '${derivative.contentType}', ${derivative.width}, ${derivative.height}, '${derivative.contentHash}', ${isPublic});`,
      `INSERT INTO photo_blob (photo_id, variant, bytes)
       VALUES ('${photoId}', '${derivative.variant}', decode('${bytes.toString('hex')}', 'hex'));`,
    );
  }
  return { sql: statements.join('\n'), result };
};

const bio = (text: string): string =>
  JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });

const coverId = randomUUID();
const headshotId = randomUUID();

const cover = await processPhoto('cover.jpg', coverId, 'The Lighthouse Letters cover');
const headshot = await processPhoto('headshot.jpg', headshotId, 'The author at home');

const content = `
UPDATE book SET
  title = 'The Lighthouse Letters',
  subtitle = 'A novel',
  blurb = 'Letters from a lighthouse keeper to the daughter he never met.',
  cover_photo_id = '${coverId}',
  retailer_links = '[{"name":"Bookshop","url":"https://bookshop.example/lighthouse"},{"name":"Amazon","url":"https://amazon.example/lighthouse"}]'
WHERE id = 1;
UPDATE author_profile SET
  name = 'Jane Author',
  short_bio = ${literal(bio('Jane Author writes about the sea.'))},
  full_bio = ${literal(bio('Jane Author has spent thirty years beside the Atlantic, and it shows in everything she writes.'))},
  headshot_photo_id = '${headshotId}',
  about_photos = '[{"photoId":"${headshotId}","caption":"At the lighthouse"}]'
WHERE id = 1;
UPDATE site_settings SET
  contact_email = 'jane@example.com',
  social_links = '[{"platform":"instagram","url":"https://instagram.com/example"}]',
  newsletter_url = 'https://newsletter.example'
WHERE id = 1;
`;

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'content.sql'), `${cover.sql}\n${headshot.sql}\n${content}`);
await pool.close({ killRunningAfterMs: 1_000 });
console.log(
  `fixtures: cover ${cover.result.width}x${cover.result.height}, headshot ${headshot.result.width}x${headshot.result.height} → fixtures/generated/content.sql`,
);
