#!/bin/sh
# Run a command inside the pinned Playwright image that CI's gates job uses,
# so Vitest browser-mode suites capture pixels with the same Chromium build
# and the same system fonts. The design system uses system font stacks
# (`--font-sans`/`--font-serif` in @tms/styles-tailwind), so a baseline
# captured on a laptop or a bare ubuntu-latest runner differs from CI's by
# more than the 1% tolerance. Capture and compare in this image only.
#
# Usage (from anywhere in the repo):
#   scripts/in-playwright-image.sh <package dir> <command...>
# Examples:
#   scripts/in-playwright-image.sh src/components/react pnpm run test:unit
#   UPDATE_SCREENSHOTS=1 scripts/in-playwright-image.sh src/apps/web pnpm run test:unit
#
# Needs a LINUX host (x64 or arm64, matching the image): the container
# reuses the host's node_modules, and on macOS or Windows those hold
# native binaries (esbuild, rollup, sharp) for the wrong platform, so
# Vitest can't start. Elsewhere, run the suite in CI.
#
# The command runs as YOUR user (`--user`), not the image's root, so the
# baselines, coverage and caches it writes into the checkout stay yours.
# HOME is the container's /tmp. The image's Node has no
# corepack and its global npm prefix needs root, so pnpm (the version in
# package.json's `packageManager`) is installed once into
# node_modules/.cache/in-playwright-image/ in the checkout (gitignored,
# user-owned) and reused after that; the first run needs registry access.
# That install holds a lock (`flock` on pnpm-<version>.lock beside it), so
# suites started at once on a fresh checkout wait for one install instead
# of racing npm into the same prefix; the others then reuse it. A failed
# install reports npm's exit status, and the next run clears the partial
# prefix before trying again.
#
# UPDATE_SCREENSHOTS and DATABASE_URL are forwarded only when set (an empty
# DATABASE_URL would fail @tms/web's env schema). The repo is mounted at its
# own absolute path so pnpm's node_modules links resolve unchanged; host
# networking lets suites reach a Postgres published on localhost. Keep
# PLAYWRIGHT_IMAGE in step with .github/workflows/ci.yml and with the
# playwright version in pnpm-lock.yaml.
set -eu

PLAYWRIGHT_IMAGE="mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5"

if [ "$#" -lt 2 ]; then
  echo "usage: $0 <package dir> <command...>" >&2
  exit 2
fi

if [ "$(uname -s)" != "Linux" ]; then
  echo "$0: needs a Linux host (the container reuses the host's node_modules)" >&2
  exit 2
fi

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
package_dir=$1
shift

pnpm_version=$(sed -n 's/.*"packageManager": *"pnpm@\([^"+]*\).*/\1/p' "$root/package.json")
if [ -z "$pnpm_version" ]; then
  echo "$0: no pnpm version in $root/package.json's packageManager" >&2
  exit 2
fi
pnpm_prefix="$root/node_modules/.cache/in-playwright-image/pnpm-$pnpm_version"
mkdir -p "$pnpm_prefix"

# Inside the container: install pnpm into the cached user prefix once (under
# the lock, re-checking after it is taken), put it on PATH, then run the
# command. `-x` is false on a dangling bin link, so a partial install from
# an interrupted run is removed and redone.
bootstrap='
install_pnpm() {
  [ -x "$PNPM_PREFIX/bin/pnpm" ] && return 0
  rm -rf "$PNPM_PREFIX/bin" "$PNPM_PREFIX/lib"
  npm install --global --prefix "$PNPM_PREFIX" --no-fund --no-audit \
    --loglevel=error "pnpm@$PNPM_VERSION" >&2 && return 0
  status=$?
  echo "in-playwright-image: npm install of pnpm@$PNPM_VERSION into $PNPM_PREFIX exited $status (see npm output above)" >&2
  return 1
}
if [ ! -x "$PNPM_PREFIX/bin/pnpm" ]; then
  (
    flock 9
    install_pnpm
  ) 9>"$PNPM_PREFIX.lock" || exit 1
fi
PATH="$PNPM_PREFIX/bin:$PATH"
export PATH
exec "$@"'

exec docker run --rm --network host \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e npm_config_cache=/tmp/npm-cache \
  -e PNPM_PREFIX="$pnpm_prefix" \
  -e PNPM_VERSION="$pnpm_version" \
  -v "$root:$root" \
  -w "$root/$package_dir" \
  -e CI="${CI:-1}" \
  -e UPDATE_SCREENSHOTS \
  -e DATABASE_URL \
  -e TRUST_PROXY="${TRUST_PROXY:-0}" \
  -e PUBLIC_ORIGIN="${PUBLIC_ORIGIN:-http://localhost:3000}" \
  "$PLAYWRIGHT_IMAGE" \
  sh -c "$bootstrap" sh "$@"
