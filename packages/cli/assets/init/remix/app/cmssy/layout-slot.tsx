import { lazy, Suspense } from "react";
import {
  CmssyLayoutRegion,
  type CmssyBlockPage,
  type CmssyLayoutGroup,
} from "@cmssy/react";
import type { CmssyRegion } from "@cmssy/remix";
import type { layout } from "../../cmssy.config";
import { blocks } from "./blocks";

const CmssyEditableLayout = lazy(() =>
  import("./editor").then((editor) => ({
    default: editor.CmssyEditableLayout,
  })),
);

export interface LayoutSlotProps {
  groups: CmssyLayoutGroup[];
  region: CmssyRegion<typeof layout>;
  page: CmssyBlockPage;
  locale: string;
  defaultLocale: string;
  enabledLocales: string[];
  edit?: { editorOrigin: string | string[] };
  data?: Record<string, unknown>;
  resolvedContent?: Record<string, Record<string, unknown>>;
}

export function LayoutSlot({
  groups,
  region,
  page,
  locale,
  defaultLocale,
  enabledLocales,
  edit,
  data,
  resolvedContent,
}: LayoutSlotProps) {
  if (edit) {
    return (
      <Suspense fallback={null}>
        <CmssyEditableLayout
          groups={groups}
          region={region}
          page={page}
          locale={locale}
          defaultLocale={defaultLocale}
          enabledLocales={enabledLocales}
          edit={edit}
          data={data}
          resolvedContent={resolvedContent}
        />
      </Suspense>
    );
  }

  return (
    <CmssyLayoutRegion
      groups={groups}
      region={region}
      blocks={blocks}
      page={page}
      locale={locale}
      defaultLocale={defaultLocale}
      enabledLocales={enabledLocales}
      blockData={data}
      blockContent={resolvedContent}
    />
  );
}
