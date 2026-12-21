import {
  CMSSY_LOCALE_HEADER,
  type Client,
  type FetchLike,
  isVerifiedEditUrl,
  isVerifiedPreviewUrl,
  mintCmssyEditToken,
  resolveEditorOrigin,
} from "@cmssy/core";
import { resolveForms } from "@cmssy/core/internal";
import { blocksToSchemas, type BlockDefinition } from "../registry";
import type { SiteOptions } from "./site";
import { verifiedBlockDataHandler } from "./verified-block-data-handler";
import type { EditBridgeConfig } from "../bridge/use-edit-bridge";
import type { CmssyRouteConfig, CmssyRouteData } from "./load-cmssy-route";

export interface SitePageData extends CmssyRouteData {
  edit?: EditBridgeConfig;
}

export async function siteRequest(
  config: CmssyRouteConfig,
  request: Request,
  url = new URL(request.url),
  pathname = url.pathname,
) {
  const credential = { draftSecret: config.draftSecret?.trim() ?? "" };
  const edit = await isVerifiedEditUrl(url, credential);
  const preview = edit || (await isVerifiedPreviewUrl(url, credential));
  return {
    path: pathname.split("/").filter(Boolean),
    locale: request.headers.get(CMSSY_LOCALE_HEADER) || undefined,
    preview,
    edit,
  };
}

export async function siteEdit(
  config: CmssyRouteConfig,
  data: CmssyRouteData,
  loaders?: Record<string, unknown>,
): Promise<EditBridgeConfig> {
  const draftSecret = config.draftSecret?.trim();
  if (!draftSecret) throw new TypeError("cmssy: edit requires a draftSecret");
  return {
    editorOrigin: resolveEditorOrigin(config.editorOrigin),
    layoutRegions: config.layout?.regions,
    acceptsEditToken: true,
    ...(loaders ? { loaderTypes: Object.keys(loaders) } : {}),
    blockDataToken: await mintCmssyEditToken(draftSecret, {
      page: data.page?.slug ?? data.pageContext.slug,
    }),
  };
}

export function uncachedFetch(fetch: FetchLike = globalThis.fetch): FetchLike {
  return (url, init) => {
    const uncached = { ...init, cache: "no-store" as const };
    return fetch(url, uncached);
  };
}

export function siteBlocks<M, P>(
  options: SiteOptions<M, P>,
  client: Client<M, P>,
): BlockDefinition[] {
  const { blocks, loaders } = options;
  if (!loaders) return blocks;
  return blocks.map((block) => {
    const loader = Object.hasOwn(loaders, block.type) && loaders[block.type];
    return loader
      ? { ...block, loader: (args) => loader({ ...args, cms: client }) }
      : block;
  });
}

export function siteBlockData<M, P>(
  config: CmssyRouteConfig,
  options: SiteOptions<M, P>,
  client: Client<M, P>,
) {
  const draftSecret = config.draftSecret?.trim();
  return verifiedBlockDataHandler({ draftSecret }, async (request, signal) => {
    signal.throwIfAborted();
    const { locale, defaultLocale, page } = request;
    const cms = client.with({ locale, preview: true, signal });
    const blocks = siteBlocks(options, cms);
    const requestOptions = {
      signal,
      retry: options.retry ?? ("interactive" as const),
      fetch: uncachedFetch(options.fetch),
    };
    async function resolveContext() {
      const context = options.appContext;
      if (typeof context !== "function") return context;
      if (!page?.slug) return;
      const current = await cms.pages.get(page.slug);
      if (current)
        return context({
          page: current,
          locale,
          path: page.slug.split("/").filter(Boolean),
        });
    }
    const [forms, appContext] = await Promise.all([
      resolveForms(
        config,
        request.blocks,
        blocksToSchemas(blocks),
        locale,
        defaultLocale,
        { ...requestOptions, folded: true, formIds: request.formIds },
      ),
      resolveContext(),
    ]);
    signal.throwIfAborted();
    return {
      config,
      blocks,
      forms,
      appContext,
      previewSecret: draftSecret,
      requestOptions,
    };
  });
}
