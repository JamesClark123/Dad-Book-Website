/**
 * AdminBookPage: book details + retailer links, edited and published by ONE
 * save (FR-012a). Values, hashes and errors arrive from the route's form
 * snapshot; the form posts natively before hydration or without JavaScript
 * (AdminEditFormView). The cover picker offers only eligible photos (ready,
 * alt text, ≥ 320 px).
 */

import type { PhotoOption } from '../../server/photo-pickers.js';
import {
  AdminEditFormView,
  type EditFormState,
  LinkListView,
  type LinkRow,
  PhotoSelectView,
  TextFieldView,
} from '../../views/admin-form-views.js';

export interface AdminBookPageProps {
  readonly form: EditFormState;
  readonly coverOptions: readonly PhotoOption[];
}

export const AdminBookPage = ({ form, coverOptions }: AdminBookPageProps) => {
  const { values, setValue, errors } = form;
  return (
    <AdminEditFormView form={form} title="Book">
      <TextFieldView
        id="book-title"
        name="title"
        label="Title"
        value={values.title as string | null}
        onChange={(value) => setValue('title', value)}
        error={errors.title ?? null}
      />
      <TextFieldView
        id="book-subtitle"
        name="subtitle"
        label="Subtitle (optional)"
        value={values.subtitle as string | null}
        onChange={(value) => setValue('subtitle', value)}
        error={errors.subtitle ?? null}
      />
      <TextFieldView
        id="book-blurb"
        name="blurb"
        label="Blurb"
        multiline
        value={values.blurb as string | null}
        onChange={(value) => setValue('blurb', value)}
        error={errors.blurb ?? null}
      />
      <PhotoSelectView
        id="book-cover"
        name="coverPhotoId"
        label="Cover photo"
        value={values.coverPhotoId as string | null}
        onChange={(value) => setValue('coverPhotoId', value)}
        options={coverOptions}
        error={errors.coverPhotoId ?? null}
      />
      <LinkListView
        idPrefix="retailer"
        name="retailerLinks"
        label="Retailer buy links"
        rows={(values.retailerLinks as readonly LinkRow[]) ?? []}
        onChange={(rows) => setValue('retailerLinks', rows)}
        columns={[
          { key: 'name', label: 'Retailer' },
          { key: 'url', label: 'Link (https://…)' },
        ]}
        addLabel="Add retailer link"
        error={errors.retailerLinks ?? null}
      />
    </AdminEditFormView>
  );
};
