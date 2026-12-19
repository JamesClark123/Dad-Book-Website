# @tms/images

The image pipeline (research R8): main-thread pre-flight (magic-byte type
allowlist, header-declared dimension caps, HEIC colour classification, ICO
structure), the per-job worker process (`worker-main.ts`, forked by the
pool; sharp + WASM libheif), and the one-per-server `ImagePool` (one running
job, four queued, 180 s timeout, graceful drain).

## Subpaths

- `.` — pre-flight, pool, types, icon variant.
- `./limits` — side-effect-free numeric limits for client bundles.
- `./worker` — the forked child entry (`TMS_IMAGE_WORKER=1` guard).

## Testing (Rule VI)

`test:unit` covers the walker, pre-flight, ICO tooling, pool lifecycle, and
the measured HEIF memory budget (`HEIF_PEAK_BUDGET_MB`, 800 MB gate) against
fixtures whose provenance each test documents: generated HEIF containers
(ffmpeg-encoded HEVC tiles via test-support), two real iPhone HEICs, and
synthetic PNG/ICO builders. `test:perf` (CI nightly) holds the timing
measurements. Non-HTTP boundary: the worker child is exercised through the
real fork, never mocked.

## Environment variables

None (Rule VIII; `env:check` is a no-op).
