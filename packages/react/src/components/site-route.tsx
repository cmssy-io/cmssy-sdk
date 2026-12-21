import type { ComponentType, ReactElement } from "react";
import type { CmssyEditablePageProps } from "./editable-page";
import type { CmssyEditableLayoutProps } from "./cmssy-editable-layout";
import type { SitePageData } from "./site-request";
import type { CmssyPageData } from "@cmssy/core";
import type { BlockDefinition } from "../registry";
import type { CmssyRouteData } from "./load-cmssy-route";
import { CmssyBlocks } from "./cmssy-blocks";
import { CmssyLayoutRegion } from "./cmssy-layout-region";

export interface SiteRoute extends CmssyRouteData {
  page: CmssyPageData;
  Content(): ReactElement;
  Region(props: { name: string }): ReactElement;
  hasRegion(name: string): boolean;
}

export function bindSiteRoute(
  data: CmssyRouteData,
  blocks: BlockDefinition[],
): SiteRoute | null {
  const {
    page,
    locale,
    defaultLocale,
    enabledLocales,
    forms,
    appContext,
    isPreview,
  } = data;
  if (!page) return null;
  const shared = {
    blocks,
    locale,
    defaultLocale,
    enabledLocales,
    forms,
    appContext,
    isPreview,
  };
  return {
    ...data,
    page,
    hasRegion(name) {
      return data.layouts.some(
        (group) =>
          group.region === name &&
          group.blocks.some((block) => block.isActive !== false),
      );
    },
    Content() {
      return (
        <CmssyBlocks
          {...shared}
          page={page}
          pageContext={{
            ...data.pageContext,
            id: page.id,
            pageType: page.pageType,
          }}
          blockData={data.blockData}
          blockContent={data.blockContent}
        />
      );
    },
    Region({ name }) {
      return (
        <CmssyLayoutRegion
          {...shared}
          groups={data.layouts}
          page={data.pageContext}
          region={name}
          blockData={data.layoutData[name]?.data}
          blockContent={data.layoutData[name]?.content}
        />
      );
    },
  };
}

export type SitePage = (props: {
  loaderData: SitePageData;
}) => ReactElement | null;

export function createSitePage(
  { blocks }: { blocks: BlockDefinition[] },
  Editor: ComponentType<CmssyEditablePageProps>,
  Layout: ComponentType<CmssyEditableLayoutProps>,
): SitePage {
  return function SitePage({ loaderData }) {
    const route = bindSiteRoute(loaderData, blocks);
    if (!route) return null;
    const { edit, locale, defaultLocale, enabledLocales, appContext } =
      loaderData;
    if (!edit)
      return (
        <>
          <route.Region name="header" />
          <main>
            <route.Content />
          </main>
          <route.Region name="footer" />
        </>
      );
    const shared = {
      blocks,
      edit,
      locale,
      defaultLocale,
      enabledLocales,
      appContext,
    };
    function region(name: string) {
      const resolved = loaderData.layoutData[name];
      return (
        <Layout
          {...shared}
          groups={loaderData.layouts}
          region={name}
          page={loaderData.pageContext}
          data={resolved?.data}
          resolvedContent={resolved?.content}
        />
      );
    }
    return (
      <>
        {region("header")}
        <main>
          <Editor
            {...shared}
            page={route.page}
            forms={route.forms}
            data={route.blockData}
            resolvedContent={route.blockContent}
          />
        </main>
        {region("footer")}
      </>
    );
  };
}
