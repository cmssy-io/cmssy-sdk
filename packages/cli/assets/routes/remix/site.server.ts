import { createSite } from "@cmssy/remix";
import { cmssy } from "../../cmssy.config";
import { blocks } from "./blocks";

export const site = createSite({ ...cmssy, blocks });
