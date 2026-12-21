import { createSitePage } from "@cmssy/remix";
import { blocks } from "../cmssy/blocks";
import { site } from "../cmssy/site.server";

export const loader = site.loader;
export const headers = site.headers;
export default createSitePage({ blocks });
