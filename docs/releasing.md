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

## Release a new major

The [support policy](./reference/support.md) is a promise to sites we cannot
see. Before a major is merged to `main`:

1. Check the date. A major comes out at least 6 months after the previous one,
   so v21 is not released before 2027-06-21.
2. Update the table in `docs/reference/support.md`: the new major, and the date
   6 months ahead on which the previous one stops getting fixes.
3. In cmssy, replace the frozen operations of the previous major that
   `apps/backend/src/graphql/delivery-support.test.ts` reads with those of the
   last minor before the new major.
4. Remove everything whose `@deprecated` tag names the new major, and what
   `GONE_IN` in `packages/core/src/__tests__/next-major.test.ts` lists for it.
   That test fails on a version that still ships them, so the major is not
   published before they are gone. Move the "Leaving in" list of
   `docs/reference/support.md` into the migration guide.

Every `@deprecated` tag ends with the major it is removed in: `Removed in v21.`
The same test fails on a tag without one. Something that must leave but has no
tag, such as a variable in an exported document, goes into `GONE_IN`.

For v21, one use of the lookup is left on purpose: `createCmssyPage` fills
`context.workspace.id` from it. Take the id from the site config the page
already reads.

## Release a critical fix for the previous major

The release service publishes `main` under `latest`, so it cannot do this. Work
by hand, from a branch that starts at the last tag of that major. For v19:

1. Push a branch `release-19` at the newest `v19` tag, unless it exists:
   `git push origin "v19.46.3^{commit}:refs/heads/release-19"`. Start a fix branch from
   it. Fix, add a test, set the next patch version in the eight packages, add a
   changelog entry.
2. Run the checks from "Prepare a release" and open a pull request from the fix
   branch into `release-19`, never into `main`. Merge it after review and publish
   from `release-19`.
3. Check out the merged commit of `release-19` in a clean worktree. Install, build
   and run the same checks again there: `pnpm pack` takes `dist` as it is, so a
   build from before the merge would be published.
4. In each of the eight packages run `pnpm pack`, then publish the tarball under
   its own tag. npm refuses `v19` as a tag name, and without `--tag` the old major
   becomes `latest` for everyone.

   ```bash
   npm publish <tarball> --tag release-19 --access public --auth-type=web
   ```

5. Check that `latest` did not move, then create the GitHub release from the
   branch, not marked as latest.

## Schema drift

The schema check compares the vendored GraphQL schema with production
separately. Review any drift before relying on new fields. Validate delivery
operations against the public schema as well.
