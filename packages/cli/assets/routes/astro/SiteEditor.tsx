import type { SitePageData } from "@cmssy/react";
import { CmssyEditableLayout, CmssyEditablePage } from "@cmssy/react/client";
import { blocks } from "./blocks";

export default function SiteEditor({ data }: { data: SitePageData }) {
  const { edit, locale, defaultLocale, enabledLocales, appContext } = data;
  if (!edit) return null;
  const shared = {
    blocks,
    edit,
    locale,
    defaultLocale,
    enabledLocales,
    appContext,
  };
  const slot = (region: string) => (
    <CmssyEditableLayout
      {...shared}
      groups={data.layouts}
      region={region}
      page={data.pageContext}
      data={data.layoutData[region]?.data}
      resolvedContent={data.layoutData[region]?.content}
    />
  );
  return (
    <>
      {slot("header")}
      <main>
        <CmssyEditablePage
          {...shared}
          page={data.page}
          forms={data.forms}
          data={data.blockData}
          resolvedContent={data.blockContent}
        />
      </main>
      {slot("footer")}
    </>
  );
}
