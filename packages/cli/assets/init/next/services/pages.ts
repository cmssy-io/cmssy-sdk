import { createCmssyClient, typedOperation } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";

type PageBatch = {
  items: { id: string; slug: string; publishedAt: string | null }[];
  hasMore: boolean;
  nextCursor: string | null;
};

const PUBLISHED_PAGES = typedOperation<
  { public: { page: { listPage: PageBatch } } },
  { workspaceSlug: string; after: string | null }
>(`query PublishedPages($workspaceSlug: String!, $after: String) {
  public {
    page {
      listPage(workspaceSlug: $workspaceSlug, limit: 100, after: $after) {
        items { id slug publishedAt }
        hasMore
        nextCursor
      }
    }
  }
}`);

const client = createCmssyClient(cmssy);

export async function publishedPaths(): Promise<{ path: string[] }[]> {
  const paths: { path: string[] }[] = [];
  const routes = new Set<string>();
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const data = await client.query(
      PUBLISHED_PAGES,
      { workspaceSlug: cmssy.workspaceSlug, after },
      { public: true, retry: "build" },
    );
    const batch: PageBatch = data?.public?.page?.listPage;
    if (!Array.isArray(batch?.items) || typeof batch.hasMore !== "boolean" ||
        (after && !batch.items.length)) {
      throw new Error("Missing published page batch");
    }
    const next = batch.nextCursor;
    if (batch.hasMore ? (!next || !batch.items.length || cursors.has(next)) : next !== null) {
      throw new Error("Invalid page cursor");
    }
    for (const page of batch.items) {
      if (!page.publishedAt) continue;
      const path = page.slug.split("/").filter(Boolean);
      const route = path.join("/");
      if (routes.has(route) || ids.has(page.id)) throw new Error("Duplicate published page");
      routes.add(route);
      ids.add(page.id);
      paths.push({ path });
    }
    if (!next) return paths;
    cursors.add(next);
    after = next;
  }
}
