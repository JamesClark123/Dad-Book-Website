/**
 * AdminAuthorPage: name, the two TipTap bios, the headshot picker, and the
 * About-photos list — one field each, saved per-field (FR-013b). The form
 * posts natively before hydration or without JavaScript (the bios then
 * post unchanged; AdminEditFormView, BioEditorView). The photo pickers
 * offer only eligible photos (ready, alt text, ≥ 320 px), listed by label
 * with a thumbnail of the chosen one.
 */

import type { PhotoOption } from '../../server/photo-pickers.js';
import {
  AdminEditFormView,
  type EditFormState,
  LinkListView,
  type LinkRow,
  type ListChoice,
  PhotoSelectView,
  TextFieldView,
} from '../../views/admin-form-views.js';
import { BioEditorView } from '../../views/bio-editor-view.js';

export interface AdminAuthorPageProps {
  readonly form: EditFormState;
  readonly headshotOptions: readonly PhotoOption[];
  readonly aboutPhotoOptions: readonly PhotoOption[];
}

/** Photo options as list choices: the label shown, the id posted. */
export const photoChoices = (options: readonly PhotoOption[]): readonly ListChoice[] =>
  options.map((option) => ({
    value: option.id,
    label: option.label,
    thumbnail: option.thumbnail,
  }));

export const AdminAuthorPage = ({
  form,
  headshotOptions,
  aboutPhotoOptions,
}: AdminAuthorPageProps) => {
  const { values, setValue, errors } = form;
  return (
    <AdminEditFormView form={form} title="Author">
      <TextFieldView
        id="author-name"
        name="name"
        label="Name (shown in the header)"
        value={values.name as string | null}
        onChange={(value) => setValue('name', value)}
        error={errors.name ?? null}
      />
      <BioEditorView
        id="author-short-bio"
        name="shortBio"
        label="Short bio (one paragraph, shown on Home)"
        kind="short-bio"
        value={values.shortBio}
        onChange={(json) => setValue('shortBio', json)}
        error={errors.shortBio ?? null}
      />
      <BioEditorView
        id="author-full-bio"
        name="fullBio"
        label="Full biography (shown on the About page)"
        kind="full-bio"
        value={values.fullBio}
        onChange={(json) => setValue('fullBio', json)}
        error={errors.fullBio ?? null}
      />
      <PhotoSelectView
        id="author-headshot"
        name="headshotPhotoId"
        label="Headshot"
        value={values.headshotPhotoId as string | null}
        onChange={(value) => setValue('headshotPhotoId', value)}
        options={headshotOptions}
        error={errors.headshotPhotoId ?? null}
      />
      <LinkListView
        idPrefix="about-photo"
        name="aboutPhotos"
        label="About page photos"
        rows={(values.aboutPhotos as readonly LinkRow[]) ?? []}
        onChange={(rows) => setValue('aboutPhotos', rows)}
        columns={[
          { key: 'photoId', label: 'Photo', choices: photoChoices(aboutPhotoOptions) },
          { key: 'caption', label: 'Caption (optional)' },
        ]}
        addLabel="Add About photo"
        error={errors.aboutPhotos ?? null}
      />
    </AdminEditFormView>
  );
};
