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
      "cmssy: no advancing cursor, narrow the filter or change the sort",
    );
  return value;
}
export async function* iterate<T>(first: () => Promise<ListResult<T>>) {
  let page: ListResult<T> | null = await first();
  while (page) {
    yield* page.items;
    page = await page.next();
  }
}
