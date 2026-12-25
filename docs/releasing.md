# Releasing the SDK

The release service reads the eight package versions from the merged commit
on `main`. It creates the tag and release notes after publishing. Do not push
a manual release tag. The GitHub workflow is inactive.

## Prepare a release

1. Set the same version on Core, React, Next, Astro, Remix, CLI, codemod and
   the ESLint plugin. Update their SDK peer ranges together. `@cmssy/types`
   has an independent version.
   For a stable version, move the version pinned in the READMEs and in
   `docs/` too: `docs-version-pins.test.ts` in `packages/core` names every
   pin that still says another version. A beta leaves the guides alone.
2. Run `node scripts/check-peer-ranges.mjs`, `pnpm install --frozen-lockfile`,
   `pnpm lint`, `pnpm -r build`, `pnpm -r typecheck`, `pnpm -r test` and
   `pnpm check-packaging`. Build before checking types because adapters read
   declarations emitted by other packages.
3. Include upgrade instructions and a changelog entry in the release PR.
   Merge after CI and review pass.

## Verify the channel

A version of the form `X.Y.Z-beta.N` publishes under `next`. The release
service compares `latest` with its pre-release snapshot for each package.
Stable `X.Y.Z` publishes under `latest`. A partial release resumes by
skipping versions already published. Check all eight versions before
upgrading consumers.

```bash
for pkg in core eslint-plugin codemod react next astro remix cli; do
  npm view "@cmssy/$pkg" dist-tags --json --prefer-online
done
```

Install the exact versions in a clean consumer, then build it and test
published pages and editor routes. For rollback, restore the previous
application code, manifest and lockfile together. Reinstall with
`pnpm install --frozen-lockfile` and redeploy the verified application.

## Schema drift

The schema check compares the vendored GraphQL schema with production
separately. Review any drift before relying on new fields. Validate delivery
operations against the public schema as well.
