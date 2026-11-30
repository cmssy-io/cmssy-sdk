import { lazy, Suspense } from "react";
import { data } from "react-router";
import {
  CmssyBlocks,
  resolveEditorBlockData,
  resolveEditorLayoutBlockData,
  type EditorBlockData,
  type ResolveLayoutBlockDataOptions,
} from "@cmssy/react";
import {
  createCmssyHeaders,
  createCmssyLoader,
  type CmssyRegion,
} from "@cmssy/remix";
import { cmssy, type layout } from "../../cmssy.config";
import { blocks } from "../cmssy/blocks";
import { LayoutSlot } from "../cmssy/layout-slot";
import type { Route } from "./+types/page";

const cmssyLoader = createCmssyLoader(cmssy, { blocks });

const CmssyEditor = lazy(() =>
  import("../cmssy/editor").then((editor) => ({ default: editor.CmssyEditor })),
);

type Region = CmssyRegion<typeof layout>;

async function resolveSlot(
  options: Omit<ResolveLayoutBlockDataOptions, "region">,
  region: Region,
) {
  const resolved = await resolveEditorLayoutBlockData({ ...options, region });
  return { data: resolved.data, resolvedContent: resolved.content };
}

export async function loader(args: Route.LoaderArgs) {
  const route = await cmssyLoader(args);
  const resolved: EditorBlockData = await resolveEditorBlockData({
    page: route.page,
    blocks,
    locale: route.locale,
    defaultLocale: route.defaultLocale,
    enabledLocales: route.enabledLocales,
    config: cmssy,
    isPreview: route.isEdit,
    previewSecret: route.isEdit ? cmssy.draftSecret : undefined,
  });

  const slotOptions = {
    groups: route.layouts,
    page: route.pageContext,
    blocks,
    locale: route.locale,
    defaultLocale: route.defaultLocale,
    enabledLocales: route.enabledLocales,
    config: cmssy,
  };
  const [header, footer] = route.isEdit
    ? [route.editorData?.header, route.editorData?.footer]
    : await Promise.all([
        resolveSlot(slotOptions, "header"),
        resolveSlot(slotOptions, "footer"),
      ]);

  const notFound = !route.page && !route.isEdit && !route.diagnostics;
  return data(
    {
      ...route,
      blockData: resolved.data,
      blockContent: resolved.content,
      layoutData: { header, footer },
    },
    notFound ? { status: 404 } : undefined,
  );
}

export const headers = createCmssyHeaders(cmssy);

export default function CmssyPage({ loaderData }: Route.ComponentProps) {
  const {
    page,
    layouts,
    pageContext,
    locale,
    defaultLocale,
    enabledLocales,
    isEdit,
    editorOrigin,
    layoutRegions,
    blockDataToken,
    acceptsEditToken,
    diagnostics,
    layoutData,
    blockData,
    blockContent,
  } = loaderData;

  if (diagnostics) {
    return <div dangerouslySetInnerHTML={{ __html: diagnostics }} />;
  }

  const slot = (region: Region) => (
    <LayoutSlot
      groups={layouts}
      region={region}
      page={pageContext}
      locale={locale}
      defaultLocale={defaultLocale}
      enabledLocales={enabledLocales}
      edit={isEdit ? { editorOrigin } : undefined}
      data={layoutData[region]?.data}
      resolvedContent={layoutData[region]?.resolvedContent}
    />
  );

  if (isEdit) {
    return (
      <>
        {slot("header")}
        <Suspense fallback={null}>
          <CmssyEditor
            page={page}
            locale={locale}
            defaultLocale={defaultLocale}
            enabledLocales={enabledLocales}
            edit={{
              editorOrigin,
              layoutRegions,
              blockDataToken,
              acceptsEditToken,
            }}
            data={blockData}
            resolvedContent={blockContent}
          />
        </Suspense>
        {slot("footer")}
      </>
    );
  }

  if (!page)
    return (
      <>
        {slot("header")}
        <main>
          <h1>Not found</h1>
        </main>
        {slot("footer")}
      </>
    );

  return (
    <>
      {slot("header")}
      <main>
        <CmssyBlocks
          page={page}
          blocks={blocks}
          locale={locale}
          defaultLocale={defaultLocale}
          enabledLocales={enabledLocales}
          blockData={blockData}
          blockContent={blockContent}
        />
      </main>
      {slot("footer")}
    </>
  );
}
