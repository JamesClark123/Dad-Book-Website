/**
 * Launch gate and clear-protection (FR-011c, FR-011d; T011; research R14).
 *
 * `missingLaunchFields` evaluates the FR-011d launch requirements over a
 * snapshot of the content (whitespace-empty counts as not set). The same
 * evaluation drives clear-protection: while the site is live, a save whose
 * post-save state would be missing a field is refused naming it. The
 * take-offline confirmation phrase is compared server-side, trimmed and
 * case-insensitive (research R14).
 */

export const TAKE_OFFLINE_PHRASE = 'take the site offline';

export interface LaunchGateInput {
  readonly bookTitle: string | null;
  readonly bookBlurb: string | null;
  readonly coverPhotoId: string | null;
  readonly retailerLinkCount: number;
  readonly authorName: string | null;
  readonly headshotPhotoId: string | null;
  readonly shortBioEmpty: boolean;
  readonly fullBioEmpty: boolean;
}

export interface LaunchFieldStatus {
  readonly field: LaunchField;
  readonly label: string;
  readonly set: boolean;
}

export type LaunchField =
  | 'bookTitle'
  | 'bookBlurb'
  | 'coverPhoto'
  | 'retailerLinks'
  | 'authorName'
  | 'headshot'
  | 'shortBio'
  | 'fullBio';

const isSetText = (value: string | null): boolean =>
  value !== null && value.trim() !== '';

/** Every FR-011d requirement with its human label and whether it is met. */
export const launchChecklist = (input: LaunchGateInput): readonly LaunchFieldStatus[] => [
  { field: 'bookTitle', label: 'the book’s title', set: isSetText(input.bookTitle) },
  { field: 'bookBlurb', label: 'the book’s blurb', set: isSetText(input.bookBlurb) },
  { field: 'coverPhoto', label: 'the book’s cover', set: input.coverPhotoId !== null },
  {
    field: 'retailerLinks',
    label: 'at least one retailer link',
    set: input.retailerLinkCount >= 1,
  },
  {
    field: 'authorName',
    label: 'the author’s name',
    set: isSetText(input.authorName),
  },
  {
    field: 'headshot',
    label: 'the author’s headshot',
    set: input.headshotPhotoId !== null,
  },
  { field: 'shortBio', label: 'the short bio', set: !input.shortBioEmpty },
  { field: 'fullBio', label: 'the full biography', set: !input.fullBioEmpty },
];

export const missingLaunchFields = (
  input: LaunchGateInput,
): readonly LaunchFieldStatus[] => launchChecklist(input).filter((status) => !status.set);

export const canLaunch = (input: LaunchGateInput): boolean =>
  missingLaunchFields(input).length === 0;

export type LaunchDecision =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

/** FR-011d: `launched` may only become true when every requirement is met. */
export const checkLaunch = (input: LaunchGateInput): LaunchDecision => {
  const missing = missingLaunchFields(input);
  if (missing.length === 0) {
    return { ok: true };
  }
  return {
    ok: false,
    message: `The site can’t launch yet — still missing: ${missing
      .map((status) => status.label)
      .join(', ')}.`,
  };
};

/**
 * FR-011d clear-protection: refuse a save whose post-save state would clear
 * a launch requirement while the site is live.
 */
export const checkClearProtection = (
  launched: boolean,
  postSaveState: LaunchGateInput,
): LaunchDecision => {
  if (!launched) {
    return { ok: true };
  }
  const missing = missingLaunchFields(postSaveState);
  if (missing.length === 0) {
    return { ok: true };
  }
  return {
    ok: false,
    message: `While the site is live you can’t clear ${missing
      .map((status) => status.label)
      .join(', ')} — switch the site off first if you really need to.`,
  };
};

/** Research R14: trimmed, case-insensitive comparison, server-side. */
export const checkTakeOfflinePhrase = (submitted: string | null | undefined): boolean =>
  (submitted ?? '').trim().toLowerCase() === TAKE_OFFLINE_PHRASE;
