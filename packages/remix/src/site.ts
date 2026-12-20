import type { Client } from "@cmssy/core";
import {
  createSite as createReactSite,
  type BlockDefinition,
  type SiteOptions,
  type SitePage,
  type SitePageData,
} from "@cmssy/react";
import {
  createSitePage as createReactSitePage,
  siteConfig,
  siteEdit,
  siteRequest,
} from "@cmssy/react/internal-server";
import { CmssyEditableLayout, CmssyEditablePage } from "@cmssy/react/client";
import { createCmssyHeaders } from "./loader";

type LooseSchema = Record<string, Record<string, unknown>>;
export interface RemixSite<Models = LooseSchema, Pages = LooseSchema> {
  client: Client<Models, Pages>;
  blockData(context: { request: Request }): Promise<Response>;
  forRequest(request: Request): Promise<Client<Models, Pages>>;
  loader(args: { request: Request }): Promise<SitePageData>;
  headers(): Record<string, string>;
}

/** Keep site configuration and data loaders in a server module. */
export function createSite<Models = LooseSchema, Pages = LooseSchema>(
  options: SiteOptions<Models, Pages>,
): RemixSite<Models, Pages> {
  const config = siteConfig(options);
  const site = createReactSite(options);
  return {
    client: site.client,
    blockData: ({ request }) => site.blockData(request),
    headers: createCmssyHeaders({
      ...config,
      draftSecret: config.draftSecret ?? "",
    }),
    async forRequest(request) {
      return site.forRequest(await siteRequest(config, request));
    },
    async loader({ request }) {
      const route = await siteRequest(config, request);
      const data = await site.load(route);
      if (!data.page) throw new Response(null, { status: 404 });
      return route.edit
        ? { ...data, edit: await siteEdit(config, data, options.loaders) }
        : data;
    },
  };
}

/** The route component needs only serializable loader data and the view registry. */
export function createSitePage(options: {
  blocks: BlockDefinition[];
}): SitePage {
  return createReactSitePage(options, CmssyEditablePage, CmssyEditableLayout);
}
