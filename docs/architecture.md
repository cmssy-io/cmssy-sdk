# Architecture: what lives where, and why

`createClient` in `@cmssy/core` provides delivery methods for any JavaScript
runtime. `createSite` adds framework-specific request handling and rendering.
See [client and site examples](reference/client.md).

## The layers

```text
@cmssy/core      data, transport, config, editor protocol, webhooks
      ↑
@cmssy/react     block registry, route resolution, views, editor bridge
      ↑
framework        Next.js, Astro or React Router request and response adapters
```

The adapters use Core directly for framework-independent work and React
for the view layer. Each adapter owns its framework dependencies.

## How to decide where a module goes

Ask what it actually touches:

| It touches…                                              | It belongs in |
| -------------------------------------------------------- | ------------- |
| HTTP, GraphQL, strings, crypto, dates, the edit protocol | `core`        |
| JSX, hooks, a component tree                             | `react`       |
| `next/headers`, `NextResponse`, `Metadata`, App Router   | `next`        |

A useful test: **could a Vue app want this?** A cart client, a webhook
verifier, a locale-from-path helper, an editor smoke test - yes, all of them.
Then they cannot live in a React or Next package, no matter who wrote them
first.

## The mistake this structure exists to prevent

Before 5.0.0 the data layer lived in `@cmssy/react` and the config, CSP, session,
webhook and cart clients lived in `@cmssy/next`. Nothing was wrong with the code

- it was in the wrong box. Two things followed:

1. **A Vue or Astro app had to install React to fetch a page.** So "headless for
   any frontend" was marketing, not a fact.
2. **The `server-only` guard could not be placed honestly.** One package mixed
   edge, RSC, client and pure code, so any boundary drawn inside it broke
   someone - and it did: shipping `server-only` on the entry broke consumers'
   middleware, and we had to revert it in 4.6.2.

Structure was the fix. The guard became a consequence of it, not a workaround.

## Inside an adapter: one entry per runtime

`@cmssy/next` spans three runtimes, and code cannot cross between them:

| Entry                    | Runs in                | Never contains                |
| ------------------------ | ---------------------- | ----------------------------- |
| `@cmssy/next`            | anywhere               | anything runtime-bound        |
| `@cmssy/next/middleware` | the edge               | `next/headers`, `server-only` |
| `@cmssy/next/server`     | RSC and route handlers | client components             |
| `@cmssy/next/client`     | the browser            | anything that reads env       |

`entry-boundary.test.ts` walks each entry's import graph and fails if one
reaches code from another's runtime. That test exists because in 4.6.2 we put
`server-only` on the shared entry and broke every consumer's middleware.

## The chain a bundler cannot see

`server-only` protects **our** modules. It cannot protect the consumer's:

```
editor.tsx ("use client")  ->  lib/locale.ts  ->  cmssy.config.ts  ->  process.env
```

Nothing in that chain imports a server-only module - and it took a live site
down (CMS-968). `@cmssy/eslint-plugin` follows the chain across the consumer's
own files and reports it, which is the only place it can be caught.

The end of that chain is not `defineCmssyConfig`. An app is free to build the
config object itself, importing the type and calling nothing, and then the only
thing about the module that still says server is what it reads: a `CMSSY_*`
variable, which the bundler never inlines because it is not `NEXT_PUBLIC_*`.
That read is what the rule looks for (CMS-1496), in the module and in the client
component itself.

## The rule is enforced, not documented

`packages/core/src/__tests__/framework-boundary.test.ts` fails if **any** file in
core imports `react`, `react-dom`, `next`, `vue` or `svelte`.

Documentation decays; a red test does not. Add a React import to core and CI
tells you the name of the file you broke it in.

## The editor protocol is shared on purpose

`bridge/protocol` and `bridge/messages` are in core, not in `@cmssy/react`,
because the editor talks to the site over `postMessage` - not over React. The
Vue bridge speaks the same protocol, or the protocol was never a protocol.
