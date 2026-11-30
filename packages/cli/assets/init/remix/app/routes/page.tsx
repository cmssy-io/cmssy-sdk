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
import { CmssyEditor } from "../cmssy/editor";
import { LayoutSlot } from "../cmssy/layout-slot";
import type { Route } from "./+types/page";

const cmssyLoader = createCmssyLoader(cmssy, { blocks });

type Region = CmssyRegion<typeof layout>;

async function resolveSlot(
  options: Omit<ResolveLayoutBlockDataOptions, "region">,
  region: Region,
) {
  const resolved = await resolveEditorLayoutBlockData({ ...options, region });
  return { data: resolved.data, resolvedContent: resolved.content };
}

export async function loader(args: Route.LoaderArgs) {
  const data = await cmssyLoader(args);
  const resolved: EditorBlockData = await resolveEditorBlockData({
    page: data.page,
    blocks,
    locale: data.locale,
    defaultLocale: data.defaultLocale,
    enabledLocales: data.enabledLocales,
    config: cmssy,
    ...(data.isEdit
      ? { isPreview: true, previewSecret: cmssy.draftSecret }
      : {}),
  });

  const slotOptions = {
    groups: data.layouts,
    page: data.pageContext,
    blocks,
    locale: data.locale,
    defaultLocale: data.defaultLocale,
    enabledLocales: data.enabledLocales,
    config: cmssy,
  };
  const [header, footer] = data.isEdit
    ? [data.editorData?.header, data.editorData?.footer]
    : await Promise.all([
        resolveSlot(slotOptions, "header"),
        resolveSlot(slotOptions, "footer"),
      ]);

  return {
    ...data,
    blockData: resolved.data,
    blockContent: resolved.content,
    layoutData: { header, footer },
  };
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
