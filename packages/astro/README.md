# @cmssy/astro

Astro bindings for a [cmssy](https://cmssy.com) headless site: middleware, page
loader, sitemap and robots. Blocks are React components from
[`@cmssy/react`](https://www.npmjs.com/package/@cmssy/react), and content comes
through [`@cmssy/core`](https://www.npmjs.com/package/@cmssy/core).

```bash
npm install --save-exact @cmssy/core@20.11.0 @cmssy/react@20.11.0 @cmssy/astro@20.11.0
npx @cmssy/cli@20.11.0 init
```

`init` writes the config, the middleware, the page route, the editor route and a
first block. The [Astro guide](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/astro.md)
explains each file, the language prefixes, layouts, retries and SEO.

A complete shop:
[`astro-storefront`](https://github.com/cmssy-io/examples/tree/main/astro-storefront).

## Versions and support

The latest major gets features and all fixes, and the previous one gets critical
fixes for 6 months after the new major is released. A Delivery API field stays
for at least 6 months after it is marked `@deprecated`. Dates and details:
[Versions and support](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/support.md).

## License

MIT
