/**
 * The shared content-save action (T047–T049): parse → validate → diff →
 * `saveContentFields` in one transaction, returning `savedHashes` for the
 * fields written or field-level `errors` with nothing saved (FR-013a/b,
 * FR-017). The site form's icon selection prepares the lazy 64×64 `icon`
 * variant BEFORE the transaction opens (data-model.md photo transitions):
 * no image encode ever runs while DB locks are held.
 * - A refusal returns the readable submitted values too (`submitted`), so a
 *   native (no-JS) post re-renders what the admin typed; `useFetcher`
 *   saves ignore it.
 * - An unexpected failure while saving (a DB blip, an encode error) is
 *   logged and returned as a form error, never thrown: a thrown action
 *   would replace the form with the error page and drop the admin's
 *   unsaved edits. Nothing is reported as saved (FR-013a). It answers 503,
 *   so React Router skips revalidating the page's loaders after the save —
 *   against a store that just failed, they would throw and the error page
 *   would replace the form anyway. Other results answer 200.
 */

import { generateIconPng } from '@tms/images';
import {
  type ContentTarget,
  type Db,
  listVersions,
  readSiteSettings,
  readVariantBytes,
  saveContentFields,
  type PreparedIconVariant,
} from '@tms/main-postgres';
import { data } from 'react-router';
import { SAVE_FAILED_MESSAGE } from '../utils/edit-form-refusals.js';
import type { ReadableContext } from './app-context.js';
import { getAdmin, getServer } from './app-context.js';
import { type FormSnapshot, type FormSpec, parseSubmission } from './edit-forms.js';

export interface ContentActionResult {
  readonly savedHashes?: Record<string, string>;
  readonly errors?: Record<string, string>;
  /** On a refusal: what was submitted, for a native post to re-render. */
  readonly submitted?: FormSnapshot;
}

export { SAVE_FAILED_MESSAGE };

/** The status of a save that failed unexpectedly (skips revalidation). */
export const SAVE_FAILED_STATUS = 503;

/** A raster photo newly selected as the site icon may lack its `icon`
 * variant; encode it now, from the always-present w320 derivative. */
const prepareIconIfNeeded = async (
  db: Db,
  fields: Record<string, unknown>,
): Promise<PreparedIconVariant | { readonly error: string } | undefined> => {
  const photoId = fields.siteIconPhotoId;
  if (typeof photoId !== 'string') {
    return undefined;
  }
  const current = await readSiteSettings(db);
  if (current.siteIconPhotoId === photoId) {
    return undefined;
  }
  const versions = await listVersions(db, photoId);
  if (versions.some((version) => version.variant === 'icon')) {
    return undefined; // ICO uploads (and re-selections) already have one.
  }
  const w320 = versions.find((version) => version.variant === 'w320');
  if (w320 === undefined) {
    return { error: 'The photo selected for the site icon isn’t ready to use.' };
  }
  const blob = await readVariantBytes(db, photoId, 'w320', w320.contentHash);
  if (blob === null) {
    return { error: 'The photo selected for the site icon isn’t ready to use.' };
  }
  const icon = await generateIconPng(blob.bytes);
  return { photoId, ...icon };
};

type SaveOutcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly message: string;
      readonly field?: string;
      /** The save threw (a DB blip, an encode error), not a refusal. */
      readonly failed?: true;
    };

/** Prepares the site icon (when needed), then saves in one transaction. */
const saveFields = async (
  db: Db,
  target: ContentTarget,
  fields: Record<string, unknown>,
): Promise<SaveOutcome> => {
  let preparedIcon: PreparedIconVariant | undefined;
  if (target === 'site') {
    const prepared = await prepareIconIfNeeded(db, fields);
    if (prepared !== undefined && 'error' in prepared) {
      return { ok: false, message: prepared.error, field: 'siteIconPhotoId' };
    }
    preparedIcon = prepared;
  }
  return saveContentFields(db, {
    target,
    fields,
    ...(preparedIcon === undefined ? {} : { preparedIcon }),
  });
};

const saveOrReportFailure = async (
  db: Db,
  target: ContentTarget,
  fields: Record<string, unknown>,
  log: (message: string, error: unknown) => void,
): Promise<SaveOutcome> => {
  try {
    return await saveFields(db, target, fields);
  } catch (error) {
    log(`content save (${target}) failed`, error);
    return { ok: false, message: SAVE_FAILED_MESSAGE, failed: true };
  }
};

const logSaveFailure = (message: string, error: unknown): void => {
  console.error(message, error);
};

export type ContentActionResponse = ReturnType<typeof data<ContentActionResult>>;

const respond = (result: ContentActionResult, status = 200): ContentActionResponse =>
  data(result, { status });

export const runContentAction = async (
  context: ReadableContext,
  request: Request,
  spec: FormSpec,
  target: ContentTarget,
  log: (message: string, error: unknown) => void = logSaveFailure,
): Promise<ContentActionResponse> => {
  getAdmin(context);
  const { client } = getServer(context);
  const parsed = parseSubmission(spec, await request.formData());
  if (Object.keys(parsed.errors).length > 0) {
    return respond({ errors: parsed.errors, submitted: parsed.submitted });
  }
  if (Object.keys(parsed.fields).length === 0) {
    return respond({ savedHashes: {} });
  }
  const result = await saveOrReportFailure(client.db, target, parsed.fields, log);
  if (!result.ok) {
    return respond(
      {
        errors: { [result.field ?? 'form']: result.message },
        submitted: parsed.submitted,
      },
      result.failed ? SAVE_FAILED_STATUS : 200,
    );
  }
  return respond({ savedHashes: parsed.savedHashes });
};
