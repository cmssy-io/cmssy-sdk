import {
  CmssyLazyEditor,
  CmssyLazyLayout,
  type CmssyLazyEditorProps,
  type CmssyLazyLayoutProps,
} from "@cmssy/react/client";
import { blocks } from "./blocks";

const load = async () => ({ blocks });

export function CmssyEditor(props: Omit<CmssyLazyEditorProps, "load">) {
  return <CmssyLazyEditor {...props} load={load} />;
}

export function CmssyEditableLayout(props: Omit<CmssyLazyLayoutProps, "load">) {
  return <CmssyLazyLayout {...props} load={load} />;
}
