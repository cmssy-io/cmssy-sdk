# Releasing the SDK

The release service reads the eight package versions from the merged commit
on `main`. It creates the tag and release notes after publishing. Do not push
a manual release tag. The GitHub workflow is inactive.

## Prepare a release

1. Set the same version on Core, React, Next, Astro, Remix, CLI, codemod and
   the ESLint plugin. Update their SDK peer ranges together. `@cmssy/types`
   has an independent version.
   For a stable version, move the version the guides pin too: the READMEs,
   `docs/` and the migration guide of the current major. Older migration
   guides are history and stay. `docs-version-pins.test.ts` in
   `packages/core` fails on a guide that names another version, a range or
   `@next` for one of the eight packages. For a major, also change the
   wording around the pins that names the major, such as "for v20". A beta
   leaves the guides on the stable version.
   A pull request that adds a pinned command while a release is open must
   move to the new version before it merges. Otherwise `main` turns red and
   the release service publishes nothing from it.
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
