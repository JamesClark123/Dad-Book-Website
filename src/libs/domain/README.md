# @tms/domain

Pure domain logic for the author website (no UI, no DB I/O, no HTTP):

- `links.ts` — FR-017a link validation: `validateAbsoluteHttpsUrl` for
  retailer/social/newsletter values; `validateBioLink` for bio link marks
  (`https://`, single-address parameterless `mailto:`, or `/`, `/about`,
  `/#buy`).
- `email.ts` — FR-017b validation + lower-case normalization.
- `passwords.ts` — FR-018d policy: ≥ 12 characters and not on the bundled
  top-100k list (`src/generated/breached-passwords.ts`, regenerated with
  `scripts/generate-breached-passwords.mjs` from SecLists'
  `xato-net-10-million-passwords-100000.txt`).
- `rich-text/` — the two bio schemas (research R10), validation/normalization
  through ProseMirror (`parseBio`, `normalizeBio`, `isEmptyBio`), and the
  allowlist HTML renderer (`renderBioHtml`).
- `launch.ts` — FR-011d launch gate + clear-protection and the FR-011c
  take-offline phrase check.
- `throttle.ts` — FR-021 policy math: the delay schedule, hourly source
  caps, and bucket derivation from a normalized address (research R7).
- `changed-fields.ts` — FR-013b per-field change detection: one normalizer
  per field kind, canonical-JSON SHA-256 hashes, and `changedFields()`
  (research R15).

## Environment variables

None (Rule VIII does not apply; `env:check` is a no-op).

## Coverage exclusions

`src/generated/**` — the checked-in generated password-list asset (data,
not logic; its wiring is asserted by `passwords.test.ts`, including that
quickstart §2's `password1234` is on the list).
