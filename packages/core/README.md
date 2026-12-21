# @cmssy/core

Use one [cmssy](https://cmssy.com) client per workspace. It works in any
framework, a browser or a script. Install `@cmssy/core@next` for the v20
beta or `@cmssy/core@20.0.0` for stable v20.

```ts
import { createClient } from "@cmssy/core";

const cms = createClient({ org: "studio", workspaceSlug: "journal" });
const home = await cms.pages.get("/");
const posts = await cms.pages.list({ parent: "/blog", locale: "pl", limit: 9 });
const more = await posts.next();
```

Run `npx @cmssy/cli@next types` with `CMSSY_ORG_SLUG` and
`CMSSY_WORKSPACE_SLUG` to generate `Models` for `createClient<Models>`.
The [delivery client guide](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/client.md)
covers records, page types, forms, commerce, preview and custom GraphQL.

`createCmssyClient`, `typedOperation` and `graphqlRequest` remain available
here. Follow the [migration guide](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/migrations/v19-to-v20.md)
to move existing imports from React.

Core also exports layout and field definitions, media and localization
helpers, the editor protocol and webhook verification. See the
[API reference](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/sdk-api.md).

## Versioning: this package, not the API

**Pinning this package does not pin the API it talks to.** They are two separate
things and only one of them is in your lockfile.

- The **package version** covers this client: its exports, their signatures, its
  behaviour. Normal semver - a major means your code may need changing.
- The **delivery API** is a hosted service. Its GraphQL schema can change on any
  deploy, and it does so without a release here. A field removed from the schema
  is gone for `@cmssy/core@16.9.0` exactly as it is for the next version.

So `"@cmssy/core": "16.9.0"` in your `package.json` is not a compatibility
guarantee against the server, and there is currently no API version you can pin
instead - the delivery endpoint has no version segment.

What protects you today:

- Every change to the schema runs against this SDK's own operations in CI before
  it can merge, so the queries shipped here keep working.
- A breaking change cannot merge silently. It fails the gate, and shipping one
  anyway requires an explicit, recorded approval.
- Fields we intend to remove are marked `@deprecated` in the schema first, which
  shows up in your codegen output and your editor.

What does not exist yet, stated plainly rather than implied: there is no
guaranteed deprecation window, no minimum notice period, and no dated API
version to pin. If your own documents select fields beyond what this package
queries, validate them against the live schema in your own CI.

## License

MIT
