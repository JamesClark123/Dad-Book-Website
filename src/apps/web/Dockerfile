# @tms/web (Rule VII): multi-stage build from the repo root context
# (compose sets context: ../../.. because this Dockerfile copies the
# workspace lockfile and sibling packages). The runtime stage carries only
# the built dist/ and the production node_modules — no .git, no dev deps,
# no fixtures, no Storybook output, and no .env baked in.
#
# Supply chain: base images are pinned by digest (bump the tag and digest
# together), and the runtime dependencies come from the committed workspace
# lockfile via `pnpm deploy --prod` (`--frozen-lockfile` semantics), so two
# builds of one commit install the same dependency tree.

ARG NODE_IMAGE=node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

FROM ${NODE_IMAGE} AS build
RUN npm install -g pnpm@12.26.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json vitest.base.ts env-check.ts biome.json ./
COPY src ./src
RUN pnpm install --frozen-lockfile
RUN cd src/apps/web && pnpm run build
# The production dependency tree of @tms/web, resolved from the lockfile.
# dist/ bundles everything except the native/heavy externals
# (scripts/bundle.mjs), which resolve from this node_modules at runtime.
RUN pnpm --filter @tms/web deploy --prod /deploy

FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /deploy/node_modules ./node_modules
COPY --from=build /repo/src/apps/web/dist ./dist
# Untrusted uploads are decoded (sharp/libvips, libheif) in the image
# worker child: run unprivileged. The app and its dependencies stay
# root-owned and read-only to this user; the only writable path the server
# needs is the image pool's job root under /tmp (os.tmpdir()).
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
