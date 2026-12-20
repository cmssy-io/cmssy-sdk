import {
  createClient,
  defineCmssyLayout,
  type Client,
  type FetchLike,
  type LayoutRegion,
  type RetryOption,
} from "@cmssy/core";
import {
  fetchPage,
  isDevelopment,
  layoutRegionIds,
  localesFromSiteConfig,
  splitLocaleFromPath,
} from "@cmssy/core/internal";
import { layoutSlotPage } from "./resolve-layout-slot";
import type { BlockDefinition, BlockLoaderArgs } from "../registry";
import {
  defineCmssyRouteConfig,
  type CmssyRouteConfig,
  type CmssyRouteData,
} from "./load-cmssy-route";
import { resolveRouteSnapshot, type SiteContext } from "./route-snapshot";
import { siteBlocks, siteBlockData, uncachedFetch } from "./site-request";
import { bindSiteRoute, type SiteRoute } from "./site-route";

type LooseSchema = Record<string, Record<string, unknown>>;

export interface SiteRequest {
  path?: string[];
  locale?: string;
  preview?: boolean;
  retry?: RetryOption;
  fetch?: FetchLike;
}

export interface SiteOptions<
  Models = LooseSchema,
  Pages = LooseSchema,
> extends Omit<CmssyRouteConfig, "layout"> {
  blocks: BlockDefinition[];
  layout?: { regions: readonly (string | LayoutRegion)[] };
  locale?: string;
  retry?: RetryOption;
  fetch?: FetchLike;
  appContext?: SiteContext;
  /** Server-side loaders keyed by block type. Only their results reach the view. */
  loaders?: Record<
    string,
    (
      input: BlockLoaderArgs & {
        cms: Client<Models, Pages>;
      },
    ) => unknown
  >;
}

export interface Site<Models = LooseSchema, Pages = LooseSchema> {
  client: Client<Models, Pages>;
  forRequest(request?: SiteRequest): Promise<Client<Models, Pages>>;
  blockData(request: Request): Promise<Response>;
  load(request?: SiteRequest): Promise<CmssyRouteData>;
  resolve(request?: SiteRequest): Promise<SiteRoute | null>;
}

export function siteConfig<M, P>(options: SiteOptions<M, P>): CmssyRouteConfig {
  const {
    org,
    workspaceSlug,
    channel,
    draftSecret,
    apiUrl,
    apiToken,
    editorOrigin,
    devToken,
    layout,
    resolveLocale,
    siteUrl,
  } = options;
  return defineCmssyRouteConfig({
    org,
    workspaceSlug,
    channel,
    draftSecret,
    apiUrl,
    apiToken,
    editorOrigin,
    devToken,
    resolveLocale,
    siteUrl,
    layout:
      layout &&
      defineCmssyLayout({
        regions: layout.regions.map((region) =>
          typeof region === "string" ? { id: region } : region,
        ),
      }),
  });
}

export function createSite<Models = LooseSchema, Pages = LooseSchema>(
  options: SiteOptions<Models, Pages>,
): Site<Models, Pages> {
  const config = siteConfig(options);
  const retry = options.retry ?? "interactive";
  const client = createClient<Models, Pages>({
    ...config,
    locale: options.locale,
    retry,
    fetch: options.fetch,
  });

  async function context(request: SiteRequest) {
    const preview = request.preview ?? false;
    const devToken = isDevelopment() ? config.devToken?.trim() : undefined;
    const fetch = request.fetch ?? options.fetch;
    const transport = {
      retry: request.retry ?? retry,
      fetch: preview || devToken ? uncachedFetch(fetch) : fetch,
    };
    const scoped = client.with({ ...transport, preview });
    const [settings, override] = await Promise.all([
      scoped.site.settings(),
      request.locale ?? config.resolveLocale?.(),
    ]);
    const languages = localesFromSiteConfig(settings);
    const route = splitLocaleFromPath(request.path, languages);
    const locale = override ?? options.locale ?? route.locale;
    const path = route.path ?? [];
    const cms = scoped.with({ locale });
    const dev = devToken
      ? { devPreview: true, devToken, workspaceId: settings?.workspaceId }
      : undefined;
    return { transport, locale, path, languages, preview, cms, dev };
  }

  async function load(request: SiteRequest = {}): Promise<CmssyRouteData> {
    const { cms, preview, locale, path, languages, dev, transport } =
      await context(request);
    const pageContext = layoutSlotPage("/" + path.join("/"));
    const previewSecret = preview ? config.draftSecret?.trim() : undefined;
    if (dev && !dev.workspaceId)
      throw new Error("cmssy: dev preview requires a workspace id");
    const [page, groups] = await Promise.all([
      dev
        ? fetchPage(config, pageContext.slug, {
            ...transport,
            ...dev,
            previewSecret,
          })
        : cms.pages.get(pageContext.slug),
      cms.layouts.get(pageContext.slug),
    ]);
    return resolveRouteSnapshot(
      config,
      {
        ...transport,
        regions: layoutRegionIds(config.layout),
        blocks: siteBlocks(options, cms),
        isPreview: preview,
        previewSecret,
        autoForms: true,
        appContext: options.appContext,
      },
      {
        groups,
        locale,
        path,
        page: pageContext,
        defaultLocale: languages.defaultLocale,
        enabledLocales: languages.locales,
      },
      page,
    );
  }

  return {
    client,
    blockData: siteBlockData(config, options, client),
    load,
    async forRequest(request = {}) {
      return (await context(request)).cms;
    },
    async resolve(request) {
      return bindSiteRoute(await load(request), options.blocks);
    },
  };
}
