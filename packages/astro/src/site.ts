import type { Client } from "@cmssy/core";
import {
  createSite as createReactSite,
  type SiteOptions,
  type SiteRoute,
  type SitePageData,
} from "@cmssy/react";
import {
  siteRequest,
  siteConfig,
  siteEdit,
} from "@cmssy/react/internal-server";
import { withoutEditPrefix } from "./page";

type LooseSchema = Record<string, Record<string, unknown>>;

export interface AstroSiteContext {
  url: URL;
  request: Request;
  isPrerendered?: boolean;
}

export interface AstroSiteRoute extends SiteRoute {
  edit?: SitePageData["edit"];
}

export interface AstroSite<Models = LooseSchema, Pages = LooseSchema> {
  client: Client<Models, Pages>;
  blockData(context: { request: Request }): Promise<Response>;
  forRequest(context: AstroSiteContext): Promise<Client<Models, Pages>>;
  resolve(context: AstroSiteContext): Promise<AstroSiteRoute | null>;
}

export function createSite<Models = LooseSchema, Pages = LooseSchema>(
  options: SiteOptions<Models, Pages>,
): AstroSite<Models, Pages> {
  const site = createReactSite(options);
  const config = siteConfig(options);
  async function context({ url, request, isPrerendered }: AstroSiteContext) {
    return {
      ...(await siteRequest(
        config,
        request,
        url,
        withoutEditPrefix(url.pathname),
      )),
      retry:
        options.retry ??
        (isPrerendered ? ("build" as const) : ("interactive" as const)),
    };
  }
  return {
    client: site.client,
    blockData: ({ request }) => site.blockData(request),
    async forRequest(astro) {
      return site.forRequest(await context(astro));
    },
    async resolve(astro) {
      const request = await context(astro);
      const route = await site.resolve(request);
      return route && request.edit
        ? { ...route, edit: await siteEdit(config, route, options.loaders) }
        : route;
    },
  };
}
