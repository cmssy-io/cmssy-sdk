# @cmssy/core

Use one [cmssy](https://cmssy.com) client per workspace. It works in any
framework, a browser or a script. Install `@cmssy/core@20.11.0`.

```ts
import { createClient } from "@cmssy/core";

const cms = createClient({ org: "studio", workspaceSlug: "journal" });
const home = await cms.pages.get("/");
const posts = await cms.pages.list({ parent: "/blog", locale: "pl", limit: 9 });
const more = await posts.next();
```

Run `npx @cmssy/cli@20.11.0 types` with `CMSSY_ORG_SLUG` and
`CMSSY_WORKSPACE_SLUG` to generate `Models` for `createClient<Models>`.
The [delivery client guide](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/client.md)
covers records, page types, forms, commerce, preview and custom GraphQL.

`createCmssyClient`, `typedOperation` and `graphqlRequest` remain available
here. Follow the [migration guide](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/migrations/v19-to-v20.md)
to move existing imports from React.

Core also exports layout and field definitions, media and localization
helpers, the editor protocol and webhook verification. See the
[API reference](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/sdk-api.md).

## Versions and support

- **SDK packages:** the latest major gets features and all fixes. The previous
  one gets critical fixes for 6 months after the new major is released. A new
  major comes out at most once every 6 months.
- **Delivery API:** it is a hosted service, and pinning this package does not
  pin it. A field, argument, input field or enum value stays for at least
  6 months after it is marked `@deprecated`. The only exception is a security
  hole.

Current dates and what counts as a critical fix:
[Versions and support](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/support.md).

Every change to the API schema is tested against the queries of both supported
majors before it is deployed. If your own queries select other fields, run
codegen against the delivery endpoint in your CI.

## License

MIT
