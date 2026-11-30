import { CmssyLazyEditor, type CmssyLazyEditorProps } from "@cmssy/react/client";

export default function CmssyEditor(props: Omit<CmssyLazyEditorProps, "load">) {
  return <CmssyLazyEditor {...props} load={() => import("./blocks")} />;
}
