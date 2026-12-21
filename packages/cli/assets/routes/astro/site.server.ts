import { createSite } from "@cmssy/astro";
import { cmssy } from "../cmssy.config";
import { blocks } from "./blocks";

export const site = createSite({ ...cmssy, blocks });
