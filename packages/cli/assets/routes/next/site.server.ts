import { createSite } from "@cmssy/next/server";
import { cmssy } from "../cmssy.config";
import { blocks } from "./blocks";
import { CmssyEditor } from "./editor";
import { EditableLayout } from "./editable-layout";

export const site = createSite({
  ...cmssy,
  blocks,
  editor: CmssyEditor,
  layoutEditor: EditableLayout,
  cache: { revalidate: 3600 },
});
