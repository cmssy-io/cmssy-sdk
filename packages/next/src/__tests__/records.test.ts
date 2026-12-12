import { beforeEach, describe, expect, it, vi } from "vitest";

const { draftMode, fetchCmssyRecord, fetchCmssyRecords } = vi.hoisted(() => ({
  draftMode: vi.fn(),
  fetchCmssyRecord: vi.fn(async () => null),
  fetchCmssyRecords: vi.fn(async () => ({
    items: [],
    total: 0,
    hasMore: false,
  })),
}));

vi.mock("next/headers", () => ({ draftMode }));
vi.mock("@cmssy/core", async (original) => ({
  ...(await original<typeof import("@cmssy/core")>()),
  fetchCmssyRecord,
  fetchCmssyRecords,
}));

import { getCmssyRecord, getCmssyRecords } from "../records";

const CONFIG = {
  org: "acme",
  workspaceSlug: "shop",
  draftSecret: "draft-secret-1234",
};

const passedOptions = (mock: { mock: { calls: unknown[][] } }, index: number) =>
  mock.mock.calls[0]?.[index] as Record<string, unknown>;

describe("getCmssyRecord (next)", () => {
  beforeEach(() => {
    draftMode.mockReset();
    fetchCmssyRecord.mockClear();
    fetchCmssyRecords.mockClear();
  });

  it("previews while draft mode is on", async () => {
    draftMode.mockResolvedValue({ isEnabled: true });

    await getCmssyRecord(CONFIG, "product", { slug: "hub" });

    expect(fetchCmssyRecord).toHaveBeenCalledWith(
      CONFIG,
      "product",
      { slug: "hub" },
      expect.objectContaining({ preview: true }),
    );
  });

  it("reads published records for a visitor", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });

    await getCmssyRecords(CONFIG, "product", { limit: 3 });

    expect(fetchCmssyRecords).toHaveBeenCalledWith(
      CONFIG,
      "product",
      expect.objectContaining({ preview: false, limit: 3 }),
    );
  });

  it("lets the caller refuse a preview while draft mode is on", async () => {
    draftMode.mockResolvedValue({ isEnabled: true });

    await getCmssyRecords(CONFIG, "product", { preview: false });

    expect(passedOptions(fetchCmssyRecords, 2).preview).toBe(false);
  });

  it("reads published records where there is no request, as in generateStaticParams", async () => {
    draftMode.mockRejectedValue(new Error("outside a request scope"));

    await getCmssyRecords(CONFIG, "product");

    expect(passedOptions(fetchCmssyRecords, 2).preview).toBe(false);
  });

  it("tags the read for the Next data cache when asked to, and keeps the option out of the query", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });
    const inner = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", inner);

    await getCmssyRecord(
      CONFIG,
      "product",
      { slug: "hub" },
      { cache: { revalidate: 60, tags: ["products"] } },
    );

    const options = passedOptions(fetchCmssyRecord, 3);
    expect(options).not.toHaveProperty("cache");
    await (options.fetch as typeof fetch)("https://api.test", {});
    expect(inner).toHaveBeenCalledWith(
      "https://api.test",
      expect.objectContaining({
        next: { revalidate: 60, tags: ["cmssy-content", "products"] },
      }),
    );
    vi.unstubAllGlobals();
  });

  it("retries a throttled read the way page reads do, patiently during a build", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });

    await getCmssyRecords(CONFIG, "product");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    await getCmssyRecord(CONFIG, "product", { slug: "hub" });
    vi.unstubAllEnvs();

    expect(passedOptions(fetchCmssyRecords, 2).retry).toBe("interactive");
    expect(passedOptions(fetchCmssyRecord, 3).retry).toBe("build");
  });

  it("keeps the retry policy the caller chose", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });

    await getCmssyRecords(CONFIG, "product", { retry: false });

    expect(passedOptions(fetchCmssyRecords, 2).retry).toBe(false);
  });

  it("keeps a fetch the caller supplied", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });
    const own = vi.fn();

    await getCmssyRecords(CONFIG, "product", {
      fetch: own as never,
      cache: { revalidate: 60 },
    });

    expect(passedOptions(fetchCmssyRecords, 2).fetch).toBe(own);
  });
});
