// `@tms/domain/rich-text`: the bio schemas, validation and renderer alone,
// without the Node-only modules the package root pulls in (`changed-fields`
// hashes with `node:crypto`), so browser code and browser tests can use the
// exact rules the server applies.
export { escapeHtml, renderBioHtml } from './render.js';
export {
  bioSchema,
  FULL_BIO_HEADING_LEVELS,
  fullBioSchema,
  shortBioSchema,
} from './schema.js';
export type { BioKind } from './schema.js';
export { isEmptyBio, isEmptyBioDoc, normalizeBio, parseBio } from './validate.js';
export type { BioJson, BioParseResult } from './validate.js';
