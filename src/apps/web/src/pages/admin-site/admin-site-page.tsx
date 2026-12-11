/**
 * AdminSitePage: footer content (copyright, contact email, social links,
 * newsletter), page titles/share meta, the logo, and the site icon
 * (FR-009/FR-009a, FR-011b, FR-017b/c). ICO-typed photos are selectable
 * ONLY as the site icon (FR-016c) — the pickers' option lists enforce it.
 * The form posts natively before hydration or without JavaScript
 * (AdminEditFormView).
 */

import type { PhotoOption } from '../../server/photo-pickers.js';
import { SOCIAL_PLATFORMS } from '../../utils/social-platforms.js';
import {
  AdminEditFormView,
  type EditFormState,
  LinkListView,
  type LinkRow,
  PhotoSelectView,
  TextFieldView,
} from '../../views/admin-form-views.js';

export interface AdminSitePageProps {
  readonly form: EditFormState;
  readonly logoOptions: readonly PhotoOption[];
  readonly shareOptions: readonly PhotoOption[];
  readonly iconOptions: readonly PhotoOption[];
}

const PLATFORM_CHOICES = SOCIAL_PLATFORMS.map((platform) => ({
  value: platform,
  label: platform,
}));

const stringValue = (values: Record<string, unknown>, name: string): string | null =>
  values[name] as string | null;

export const AdminSitePage = ({
  form,
  logoOptions,
  shareOptions,
  iconOptions,
}: AdminSitePageProps) => {
  const { values, setValue, errors } = form;
  return (
    <AdminEditFormView form={form} title="Site settings">
      <PhotoSelectView
        id="site-logo"
        name="logoPhotoId"
        label="Logo (optional; replaces the author name in the header)"
        value={stringValue(values, 'logoPhotoId')}
        onChange={(value) => setValue('logoPhotoId', value)}
        options={logoOptions}
        error={errors.logoPhotoId ?? null}
      />
      <TextFieldView
        id="site-copyright"
        name="copyrightLine"
        label="Copyright line (optional)"
        value={stringValue(values, 'copyrightLine')}
        onChange={(value) => setValue('copyrightLine', value)}
        error={errors.copyrightLine ?? null}
      />
      <TextFieldView
        id="site-contact"
        name="contactEmail"
        label="Contact email (optional)"
        value={stringValue(values, 'contactEmail')}
        onChange={(value) => setValue('contactEmail', value)}
        error={errors.contactEmail ?? null}
      />
      <LinkListView
        idPrefix="social"
        name="socialLinks"
        label="Social links"
        rows={(values.socialLinks as readonly LinkRow[]) ?? []}
        onChange={(rows) => setValue('socialLinks', rows)}
        columns={[
          { key: 'platform', label: 'Platform', choices: PLATFORM_CHOICES },
          { key: 'url', label: 'Link (https://…)' },
        ]}
        addLabel="Add social link"
        error={errors.socialLinks ?? null}
      />
      <TextFieldView
        id="site-newsletter"
        name="newsletterUrl"
        label="Newsletter link (optional, https://…)"
        value={stringValue(values, 'newsletterUrl')}
        onChange={(value) => setValue('newsletterUrl', value)}
        error={errors.newsletterUrl ?? null}
      />
      <h2 className="font-semibold text-foreground text-lg">Page titles and sharing</h2>
      <TextFieldView
        id="site-home-title"
        name="homeTitle"
        label="Home page title (falls back to the book title)"
        value={stringValue(values, 'homeTitle')}
        onChange={(value) => setValue('homeTitle', value)}
        error={errors.homeTitle ?? null}
      />
      <TextFieldView
        id="site-home-desc"
        name="homeShareDescription"
        label="Home share description (falls back to the blurb)"
        value={stringValue(values, 'homeShareDescription')}
        onChange={(value) => setValue('homeShareDescription', value)}
        error={errors.homeShareDescription ?? null}
      />
      <PhotoSelectView
        id="site-home-share"
        name="homeSharePhotoId"
        label="Home share image (falls back to the cover)"
        value={stringValue(values, 'homeSharePhotoId')}
        onChange={(value) => setValue('homeSharePhotoId', value)}
        options={shareOptions}
        error={errors.homeSharePhotoId ?? null}
      />
      <TextFieldView
        id="site-about-title"
        name="aboutTitle"
        label="About page title (falls back to the author name)"
        value={stringValue(values, 'aboutTitle')}
        onChange={(value) => setValue('aboutTitle', value)}
        error={errors.aboutTitle ?? null}
      />
      <TextFieldView
        id="site-about-desc"
        name="aboutShareDescription"
        label="About share description (falls back to the short bio)"
        value={stringValue(values, 'aboutShareDescription')}
        onChange={(value) => setValue('aboutShareDescription', value)}
        error={errors.aboutShareDescription ?? null}
      />
      <PhotoSelectView
        id="site-about-share"
        name="aboutSharePhotoId"
        label="About share image (falls back to the headshot, then the cover)"
        value={stringValue(values, 'aboutSharePhotoId')}
        onChange={(value) => setValue('aboutSharePhotoId', value)}
        options={shareOptions}
        error={errors.aboutSharePhotoId ?? null}
      />
      <PhotoSelectView
        id="site-icon"
        name="siteIconPhotoId"
        label="Site icon (favicon)"
        value={stringValue(values, 'siteIconPhotoId')}
        onChange={(value) => setValue('siteIconPhotoId', value)}
        options={iconOptions}
        error={errors.siteIconPhotoId ?? null}
      />
    </AdminEditFormView>
  );
};
