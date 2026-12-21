import { CmssyError } from "./delivery-runtime";
export type Sort<Key extends string> = string extends Key
  ? Record<string, "asc" | "desc">
  : {
      [K in Key]: Record<K, "asc" | "desc"> &
        Partial<Record<Exclude<Key, K>, never>>;
    }[Key];

export function deliverySort(
  sort?: Record<string, "asc" | "desc" | undefined>,
): `${string}_${"asc" | "desc"}` | undefined {
  if (!sort) return;
  const entries = Object.entries(sort);
  const first = entries[0];
  if (
    entries.length !== 1 ||
    !first ||
    !first[0] ||
    (first[1] !== "asc" && first[1] !== "desc")
  )
    throw new TypeError("cmssy: sort needs a single field and direction");
  return `${first[0]}_${first[1]}`;
}
export interface ListResult<T> {
  items: T[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
  next(): Promise<ListResult<T> | null>;
}
export function pageSize(limit = 20, max = 50) {
  if (!Number.isInteger(limit) || limit < 1 || limit > max)
    throw new RangeError(`cmssy: limit must be from 1 to ${max}`);
  return limit;
}
export function nextPage<T>(
  result: Omit<ListResult<T>, "next">,
  read: () => Promise<ListResult<T>>,
): ListResult<T> {
  const { hasMore } = result;
  return {
    ...result,
    async next() {
      if (!hasMore) return null;
      if (!result.items.length)
        throw new CmssyError(
          "PAGINATION_ERROR",
          "cmssy: empty page with more results",
        );
      return read();
    },
  };
}
export function nextCursor(value: string | null, previous?: string): string {
  if (!value || value === previous)
    throw new CmssyError(
      "PAGINATION_ERROR",
      "cmssy: no advancing cursor. Structured sorts stop at offset 10000. Narrow the filter or use a scalar sort.",
    );
  return value;
}
export interface IterationOptions {
  /** Stop after this many items across all requests. */
  maxItems?: number;
}

export function itemBudget(maxItems?: number): number {
  if (maxItems === undefined) return Infinity;
  if (!Number.isSafeInteger(maxItems) || maxItems < 1)
    throw new RangeError("cmssy: maxItems must be a positive safe integer");
  return maxItems;
}

export async function* iterate<
  T,
  O extends IterationOptions & {
    limit?: number;
    after?: string;
    offset?: number;
  },
>(options: O, list: (options: O) => Promise<ListResult<T>>, byOffset = false) {
  let remaining = itemBudget(options.maxItems);
  const size = pageSize(options.limit);
  const seen = new Set<string>();
  if (options.after) seen.add(options.after);
  let offset = options.offset ?? 0;
  let limit = Math.min(size, remaining);
  let page: ListResult<T> | null = await list({ ...options, limit });
  while (page) {
    const cursor: string | null = page.nextCursor;
    if (cursor && seen.has(cursor))
      throw new CmssyError("PAGINATION_ERROR", "cmssy: repeated page cursor");
    if (cursor) seen.add(cursor);
    if (page.items.length > limit)
      throw new CmssyError(
        "PAGINATION_ERROR",
        "cmssy: page exceeded the requested limit",
      );
    yield* page.items;
    remaining -= page.items.length;
    offset += page.items.length;
    if (!remaining || !page.hasMore) return;
    if (remaining < limit && page.items.length) {
      // Only a shorter final request needs a new window. Keep next()'s
      // bound transport and server continuation for normal pages.
      limit = remaining;
      const window = byOffset
        ? { offset }
        : { offset: undefined, after: nextCursor(cursor) };
      page = await list({ ...options, ...window, limit });
    } else {
      page = await page.next();
    }
  }
}
