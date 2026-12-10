# Specification Quality Checklist: Author Website — Initial Implementation

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-08
**Last re-run**: 2026-12-08, after addressing the ninth PR #1 spec review (of commit 6f23318)
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification
- [ ] Review-time defaults confirmed by the owner (see the spec's "Decisions made during spec review" section)

## Notes

- Items marked incomplete require spec updates before `/speckit-clarify` or `/speckit-plan`
- A `/speckit-clarify` session was held on 2026-12-08 (4 questions asked and
  answered by the project owner: newsletter behavior, contact link,
  first-admin provisioning, password recovery). Answers are recorded in the
  spec's Clarifications section. Remaining reasonable defaults (e.g.
  buy-nav anchoring to the Home hero) are documented in Assumptions.
- **Re-run after the PR #1 review (2026-12-08).** The first pass marked
  "Requirements are testable and unambiguous", "Edge cases are identified"
  and "Dependencies and assumptions identified" as passing too early. The
  review found gaps in each, and they are now closed:
  - *Ambiguities resolved*: seeding vs recovery semantics (FR-018a,
    FR-018b, FR-018e); exactly one book (FR-012a); publish-on-save
    (FR-013); behaviour across servers and under concurrent admin actions
    (FR-013, FR-019a); theme (FR-010); social link shape (FR-017c).
  - *Edge cases added*: zero retailer links, removing a photo in use,
    oversized or non-image uploads, failed data load, zero admins,
    concurrent edits and removals, deliberate lockout, visitors without an
    email app, and pre-launch visits.
  - *Dependencies and assumptions*: a "Deviations from the ERD" section now
    lists where the spec overrides the ERD (first admin, books, storage,
    theme, public read access), so `/speckit-plan` knows the spec wins.
  - The review-time defaults that the owner has not confirmed are listed
    under "Decisions made during spec review" in the spec.
- **Re-run after the second PR #1 review (of ef37fbf, 2026-12-08).** That
  review found gaps in requirements added by the first re-run, so
  "Requirements are testable and unambiguous" and "Edge cases are
  identified" were again passing too early. Now closed:
  - *Ambiguities resolved*: seeding never fires after a failed or
    unconfirmed data load, and a non-compliant seed password fails the
    deployment (FR-018a, FR-018f); a forced password change blocks all
    other access, and unused temporary passwords expire (FR-018d);
    throttling slows the account but never locks it, and the throttling
    source is server-determined (FR-021); last-save-wins is per field
    (FR-013b); one author name drives the header (FR-006); `https://`
    only (FR-017a); un-launching is allowed (FR-011c, FR-011d).
  - *Edge cases added*: post-launch missing optional content and the
    share-preview fallbacks (FR-011b, FR-011e); launching, or staying
    live, with no retailer link (FR-011d); phone photo location metadata
    and HEIC uploads (FR-016c, FR-016e); signed-in vs anonymous caching of
    the same address before launch (FR-011c); a photo removal racing a
    save that uses it (FR-019a); a seed password that fails the password
    policy.
- **Re-run after the third PR #1 review (of bc1866b, 2026-12-08).** The
  review found gaps in wording added by the second re-run. Each is closed
  by tightening the existing requirement, not by adding a feature:
  - *Ambiguities resolved*: seeding is a deliberate one-shot action, and a
    server that finds no admin accounts treats it as a failed load
    (FR-018a, FR-018f); only admins who have set their own password count
    towards FR-019, and a temporary password expires 72 hours after it was
    set (FR-018d, FR-019, SC-006); the per-account sign-in limit caps how
    often the password is checked, refuses at once, and exempts browsers
    that have signed in before; an IPv6 source is its /64 (FR-021); a list
    is one field for last-save-wins (FR-013b); empty or whitespace-only
    content counts as not set (FR-011d); alt text is required wherever a
    photo appears on a page, and ICO is site-icon only (FR-016c, FR-016d).
  - *Edge cases added*: un-launch serves "temporarily unavailable" rather
    than no-index (FR-011c); replacing the book while live is one save
    (FR-012a); handover with an unused temporary password; seed
    credentials left in configuration; attackers sharing the admin's
    network address; HEIC conversion cost; colour profiles (FR-016e);
    `mailto:` and same-site links in the bios (FR-017a).
  - *Dependencies*: a new "Constraints from the shared rules" section
    flags that FR-011b, FR-011c and SC-007 need server-rendered or
    prerendered HTML, which the shared rules' single-page-app mandate only
    allows through an amendment. That is an owner decision.
- **Re-run after the fourth PR #1 review (of 21df9f4, 2026-12-08).** Each
  finding is closed with the smallest wording change, or by removing a
  mechanism, not by adding one:
  - *Removed*: the sign-in exemption for browsers that have signed in
    before (FR-021); recovery creating an account (FR-018b); the cover's
    title-derived alt-text default (FR-016d).
  - *Ambiguities resolved*: recovery has seeding's checks and refuses
    without writing, and a failed load logs its reason for the operator
    (FR-018b, FR-018e, FR-018f); the book swap and replaced covers are
    bound by SC-003 (FR-012a); same-site bio links are the site's routes
    stored as paths, and `mailto:` links have one address and no
    parameters (FR-017a); public reads are limited to the holding page
    whenever the site is off (FR-014a), and its message differs before
    and after the first launch (FR-011c); setting another admin's
    password is covered by the last-admin rule (FR-019, FR-019a).
  - *Edge cases*: a new book that is not on sale yet uses a pre-order
    link, and switching off is for short takedowns; what the operator
    checks when no admin accounts are found.
  - *Dependencies*: the "Constraints from the shared rules" section now
    also covers Rule VII (containers) against the ERD's Vercel hosting,
    and says what prerendering within the rules would cost.
- **Re-run after the fifth PR #1 review (of 315cfa4, 2026-12-08).** Each
  finding is closed with a wording change; no mechanism is added:
  - *Ambiguities resolved*: attempts refused inside the per-account delay
    count against their source, and IPv6 per-source limits also apply to
    the enclosing /56 and /48 (FR-021); a failed load also logs which
    store was read and whether it holds the site's content (FR-018f);
    switching off after launch takes pages and data down, and image files
    already public may stay cached (FR-014a); FR-012a states what pages
    show after a book swap, not how long unused images stay cached; the
    alt text of a photo in use can't be cleared (FR-016d, FR-019a); the
    buy-options bio link is `/#buy`-style and behaves like FR-008
    (FR-017a, FR-008); the admin panel warns about long switch-offs
    (FR-011c).
  - *Edge cases*: the real cost of the accepted sign-in risk (a handful
    of addresses, about 360 checked failures an hour, signed-in admins
    unaffected); the right store losing its admins is fixed by a
    documented manual procedure outside the product (FR-018e); link
    previews keep old content after a book swap or share-image change
    (Assumptions).
- **Re-run after the sixth PR #1 review (of b0cd16e, 2026-12-08).** Each
  finding is closed with a wording change; no mechanism is added:
  - *Ambiguities resolved*: refused attempts still count against their
    source, but the per-source limit tolerates a person retrying by hand,
    so the "lifts within 10 s" promise holds for the admin (FR-021); the
    enclosing IPv6 /56 and /48 have their own, higher limits rather than
    the /64's (FR-021); the site's own storage and servers stop serving an
    unused or switched-off image within the SC-003 window, and removing a
    photo deletes its public versions (FR-014a, FR-016); the manual
    no-admins procedure is an operator runbook the plan delivers, a
    hand-added password is covered by FR-018d, and the procedure ends by
    restarting or redeploying the servers (FR-018d, FR-018e, FR-018f); the
    switch-off warning is a confirmation before the change is saved
    (FR-011c); whitespace-only alt text counts as missing (FR-011d,
    FR-016d).
  - *Edge cases*: an admin retrying by hand during an attack, and an
    admin on a mobile carrier block shared with an attacker; pulling a
    single photo off the site, with CDN purging as an owner decision.
- **Re-run after the seventh PR #1 review (of 4a2b7ae, 2026-12-08).** Each
  finding is closed with a wording change; no mechanism is added:
  - *Ambiguities resolved*: over a longer window (e.g. an hour) each
    source's limit stays well below the ~360 checked failures an hour
    that keep the account inside its delay, so one address can't do it
    alone, and the stated cost is now "360 divided by that limit" rather
    than "a handful of addresses" (FR-021); the "lifts within 10 s" promise
    is scoped to an admin who retried by hand for a few minutes; images
    shown to admins but not to visitors are never served or cached for
    anyone else, and a refusal to serve an image isn't cached beyond the
    SC-003 window (FR-014a); removing a photo deletes every stored
    version, including the private original (FR-016).
  - *Edge cases*: a removed photo can stay in backups until they rotate
    out (Assumptions).
- **Re-run after the eighth PR #1 review (of 640f8d3, 2026-12-08).** Each
  finding is closed with a wording change; no mechanism is added:
  - *Ambiguities resolved*: the enclosing IPv6 /56 and /48 limits are now
    also well below ~360 an hour over the longer window (e.g. about 150
    and 250), so one IPv6 range can't keep the admin out, and the stated
    cost adds "on IPv6, at least two separate /48s" (FR-021); the manual
    retry example is now one attempt every 5 seconds for up to 3 minutes
    (about 36 attempts), and the tolerated retrying must stay well below
    the hourly limit (e.g. under half), so the two examples agree; the
    duplicated hourly-cap sentence in the summary is removed.
  - *Edge cases*: a photo removal that fails partway shows an error and
    keeps the photo listed in the admin panel until a retry deletes every
    remaining version, so a removal never leaves the GPS-bearing original
    with nothing pointing to it (FR-016); the ninth re-run extends this
    to failed or abandoned uploads.
- **Re-run after the ninth PR #1 review (of 6f23318, 2026-12-08).** Each
  finding is closed with a wording change; no mechanism is added:
  - *Ambiguities resolved*: a photo marked as not fully removed can't be
    selected for any use, and retrying its removal is the only action on
    it; FR-019a's concurrency example now covers retrying a removal
    (FR-016, FR-019a); no stored version of a photo, including its private
    original, may exist without the photo being listed in the admin panel,
    so an upload that fails or is abandoned deletes whatever it stored or
    leaves the photo listed as failed until a retry or removal deletes it
    (FR-016); the duplicated /56 and /48 hourly-limit mention in the
    summary is removed.
  - *Edge cases*: a removal retried while another admin's save starts
    using the photo; an upload that fails or is abandoned after the
    original is stored.
- **Owner sign-off is still outstanding.** The "Decisions made during spec
  review" are defaults chosen in the AI reviews, not owner answers,
  so the "Review-time defaults confirmed by the owner" item stays
  unchecked. Several are product decisions (holding page and launch
  gate, publish-on-save, single dark theme, social platform list,
  replacing the book while live, the shared-rules amendment for server
  rendering and Rule VII containers against the ERD's Vercel hosting).
  The owner must confirm or overrule them before `/speckit-plan` runs.
- The "Deviations from the ERD" section names parts of the ERD's design so
  it can say where the spec overrides them; the requirements themselves
  stay technology-agnostic. FR-010a and SC-008 cite WCAG 2.2 AA, and
  FR-016c names image formats; these are standards and user-visible
  constraints rather than implementation choices.
- `.specify/memory/constitution.md` on `main` is still the unfilled speckit
  template. Run `/speckit-constitution` before `/speckit-plan`, or the
  plan's Constitution Check runs against placeholders.
