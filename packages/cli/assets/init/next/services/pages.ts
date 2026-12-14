import { fetchAllCmssyPageSummaries } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";

export async function publishedPaths(): Promise<{ path: string[] }[]> {
  const pages = await fetchAllCmssyPageSummaries(cmssy, { retry: {} });
  return pages
    .filter((page) => page.publishedAt)
    .map((page) => ({
      path: (page.slug ?? "").split("/").filter(Boolean),
    }));
}
