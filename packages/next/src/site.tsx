import type { ComponentType, ReactElement } from "react";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";
import type { Client, CmssyLocalizedValue } from "@cmssy/core";
import {
  fetchPageMeta,
  isDevelopment,
  splitLocaleFromPath,
} from "@cmssy/core/internal";
import {
  createSite as createReactSite,
  type CmssyLayoutEditableProps,
  type SiteOptions,
  type SiteRoute,
} from "@cmssy/react";
import { CmssyLocaleProvider } from "@cmssy/react/internal";
import { siteConfig, siteEdit } from "@cmssy/react/internal-server";
import {
  renderEditDiagnosticsPage,
  resolveBridgeOrigin,
  resolveEditorRequest,
  type CmssyEditorProps,
} from "./create-cmssy-page";
import { cmssyCachedFetch, type CmssyDataCacheOptions } from "./data-cache";
import { nextRetryMode } from "./retry-mode";

type LooseSchema = Record<string, Record<string, unknown>>;

export interface NextSiteOptions<
  Models = LooseSchema,
  Pages = LooseSchema,
> extends SiteOptions<Models, Pages> {
  editor?: ComponentType<CmssyEditorProps>;
  layoutEditor?: ComponentType<CmssyLayoutEditableProps>;
  cache?: CmssyDataCacheOptions;
}

interface SiteMetadata {
  title?: string;
  description?: string;
  keywords?: string[];
}
interface Params {
  path?: string[];
  locale?: string;
}
interface PageProps {
  params?: Promise<Params>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export interface NextSite<Models = LooseSchema, Pages = LooseSchema> {
  client: Client<Models, Pages>;
  blockData(request: Request): Promise<Response>;
  forRequest(params?: Params): Promise<Client<Models, Pages>>;
  resolve(params?: Params): Promise<SiteRoute | null>;
  Page(props: PageProps): Promise<ReactElement>;
  EditPage(props: PageProps): Promise<ReactElement>;
  generateMetadata(props: PageProps): Promise<SiteMetadata>;
}

function localeContext({ locale, defaultLocale, enabledLocales }: SiteRoute) {
  return { current: locale, default: defaultLocale, enabled: enabledLocales };
}

export function createSite<Models = LooseSchema, Pages = LooseSchema>(
  options: NextSiteOptions<Models, Pages>,
): NextSite<Models, Pages> {
  const config = siteConfig(options);
  const draftSecret = config.draftSecret?.trim() ?? "";
  const retry = options.retry ?? nextRetryMode();
  const site = createReactSite({ ...options, retry });
  const cachedFetch =
    options.fetch ?? (options.cache && cmssyCachedFetch(options.cache));
  async function context({ path, locale }: Params = {}) {
    const preview = (await draftMode()).isEnabled;
    return {
      path,
      locale,
      preview,
      retry,
      fetch: preview ? options.fetch : cachedFetch,
    };
  }
  async function resolve(params?: Params) {
    return site.resolve(await context(params));
  }

  return {
    client: site.client,
    blockData: site.blockData,
    resolve,
    async forRequest(params) {
      return site.forRequest(await context(params));
    },
    async Page({ params }) {
      const route = await resolve(await params);
      if (!route) notFound();
      return (
        <CmssyLocaleProvider value={localeContext(route)}>
          <route.Region name="header" />
          <main>
            <route.Content />
          </main>
          <route.Region name="footer" />
        </CmssyLocaleProvider>
      );
    },
    async EditPage({ params, searchParams }) {
      const query = (await searchParams) ?? {};
      if (!(await resolveEditorRequest(query, draftSecret))) {
        if (isDevelopment())
          return renderEditDiagnosticsPage({ ...config, draftSecret }, query);
        notFound();
      }
      const { editor: Editor, layoutEditor: Layout } = options;
      if (!Editor)
        throw new Error("cmssy: EditPage requires an editor component");
      const { path, locale: override } = (await params) ?? {};
      const route = await site.resolve({
        path,
        locale: override,
        preview: true,
      });
      if (!route) notFound();
      const { locale, defaultLocale, enabledLocales, appContext } = route;
      const edit = {
        ...(await siteEdit(config, route, options.loaders)),
        editorOrigin: resolveBridgeOrigin(config.editorOrigin),
        acceptsDraftToken: true,
      };
      const shared = {
        locale,
        defaultLocale,
        enabledLocales,
        appContext,
        edit,
      };
      const region = (name: string) =>
        Layout ? (
          <Layout
            {...shared}
            groups={route.layouts}
            region={name}
            page={route.pageContext}
            data={route.layoutData[name]?.data}
            resolvedContent={route.layoutData[name]?.content}
          />
        ) : (
          <route.Region name={name} />
        );
      return (
        <CmssyLocaleProvider value={localeContext(route)}>
          {region("header")}
          <main>
            <Editor
              {...shared}
              page={route.page}
              data={route.blockData}
              resolvedContent={route.blockContent}
              forms={route.forms}
            />
          </main>
          {region("footer")}
        </CmssyLocaleProvider>
      );
    },
    async generateMetadata({ params, searchParams }) {
      const request = await context(await params);
      // The current metadata query only serves published content.
      if (
        request.preview ||
        (await resolveEditorRequest((await searchParams) ?? {}, draftSecret))
      )
        return {};
      const [languages, override] = await Promise.all([
        site.client.with({ fetch: request.fetch }).site.locales(),
        request.locale ?? config.resolveLocale?.(),
      ]);
      const split = splitLocaleFromPath(request.path, languages);
      const locale = override ?? options.locale ?? split.locale;
      const meta = await fetchPageMeta(config, split.path, {
        fetch: request.fetch,
        retry,
      });
      if (!meta) return {};
      const text = (value: CmssyLocalizedValue) =>
        typeof value === "string"
          ? value
          : (value?.[locale] ?? value?.[languages.defaultLocale]);
      return {
        title: text(meta.seoTitle) ?? text(meta.displayName),
        description: text(meta.seoDescription),
        keywords: meta.seoKeywords ?? undefined,
      };
    },
  };
}
