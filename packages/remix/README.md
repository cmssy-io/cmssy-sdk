# @cmssy/remix

React Router 7+ (Remix) bindings for a [cmssy](https://cmssy.com) headless site:
route loader, the headers that let the editor frame your site, sitemap and
robots. Blocks come from
[`@cmssy/react`](https://www.npmjs.com/package/@cmssy/react), and content comes
through [`@cmssy/core`](https://www.npmjs.com/package/@cmssy/core).

```bash
npm install --save-exact @cmssy/core@20.10.0 @cmssy/react@20.10.0 @cmssy/remix@20.10.0
npx @cmssy/cli@20.10.0 init
```

`init` writes the config, the route and a first block. The
[React Router guide](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/remix.md)
explains each file, layouts, retries, SEO and why there is no `/cmssy-edit`
route.

A complete shop:
[`remix-storefront`](https://github.com/cmssy-io/examples/tree/main/remix-storefront).

## Versions and support

The latest major gets features and all fixes, and the previous one gets critical
fixes for 6 months after the new major is released. A Delivery API field stays
for at least 6 months after it is marked `@deprecated`. Dates and details:
[Versions and support](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/support.md).

## License

MIT
