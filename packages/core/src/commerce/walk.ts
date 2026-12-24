import { CmssyError } from "../data/delivery-runtime";
import { itemBudget, type IterationOptions } from "../data/pagination";

export interface CommercePage<T> {
  items: T[];
  nextCursor: string | null;
}

export async function* walk<T, O extends IterationOptions & { after?: string }>(
  { maxItems, ...options }: O,
  list: (options: Omit<O, "maxItems">) => Promise<CommercePage<T>>,
): AsyncGenerator<T, void, undefined> {
  let remaining = itemBudget(maxItems);
  const seen = new Set<string>();
  let after = options.after;
  for (;;) {
    const page = await list({ ...options, after } as Omit<O, "maxItems">);
    for (const item of page.items) {
      yield item;
      remaining -= 1;
      if (!remaining) return;
    }
    if (!page.nextCursor) return;
    if (seen.has(page.nextCursor))
      throw new CmssyError("PAGINATION_ERROR", "cmssy: repeated page cursor");
    seen.add(page.nextCursor);
    after = page.nextCursor;
  }
}
