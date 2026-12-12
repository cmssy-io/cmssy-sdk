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
const { headers } = vi.hoisted(() => ({ headers: vi.fn() }));

vi.mock("next/headers", () => ({ draftMode, headers }));
vi.mock("@cmssy/core", async (original) => ({
  ...(await original<typeof import("@cmssy/core")>()),
  fetchCmssyRecord,
  fetchCmssyRecords,
}));

import {
  CMSSY_RECORD_DRAFT_HEADER,
  encodeCmssyRecordDraft,
  mintCmssyRecordDraftToken,
} from "@cmssy/core";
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

describe("getCmssyRecord (next) and an unsaved draft", () => {
  const stored = () => ({
    id: "rec_1",
    data: { title: "Stored", price: 100 },
  });

  async function sendDraft(locale = "pl") {
    const payload = encodeCmssyRecordDraft({
      recordId: "rec_1",
      locale,
      values: { title: "Unsaved", price: "1" },
    });
    const token = await mintCmssyRecordDraftToken(CONFIG.draftSecret, payload);
    headers.mockResolvedValue(
      new Headers({ [CMSSY_RECORD_DRAFT_HEADER]: `${token} ${payload}` }),
    );
  }

  beforeEach(() => {
    draftMode.mockReset();
    headers.mockReset();
    fetchCmssyRecord.mockClear();
    fetchCmssyRecords.mockClear();
    draftMode.mockResolvedValue({ isEnabled: true });
  });

  it("lays the verified draft over the record it fetched", async () => {
    await sendDraft();
    fetchCmssyRecord.mockResolvedValueOnce(stored() as never);

    const record = await getCmssyRecord(CONFIG, "product", { slug: "hub" });

    expect(record?.data).toEqual({ title: "Unsaved", price: 100 });
  });

  it("applies the draft after the read, so what the data cache holds is the stored record", async () => {
    await sendDraft();
    const fetched = stored();
    fetchCmssyRecord.mockResolvedValueOnce(fetched as never);
    const inner = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", inner);

    const record = await getCmssyRecord(
      CONFIG,
      "product",
      { slug: "hub" },
      { cache: { revalidate: 60 } },
    );

    expect(record?.data.title).toBe("Unsaved");
    expect(record).not.toBe(fetched);
    expect(fetched).toEqual(stored());
    await expect(fetchCmssyRecord.mock.results[0]?.value).resolves.toEqual(
      stored(),
    );
    const options = passedOptions(fetchCmssyRecord, 3);
    expect(JSON.stringify(options)).not.toContain("Unsaved");
    await (options.fetch as typeof fetch)("https://api.test", { body: "{}" });
    expect(JSON.stringify(inner.mock.calls)).not.toContain("Unsaved");
    expect(inner).toHaveBeenCalledWith(
      "https://api.test",
      expect.objectContaining({
        next: { revalidate: 60, tags: ["cmssy-content"] },
      }),
    );
    vi.unstubAllGlobals();
  });

  it("never applies it when the caller refused a preview", async () => {
    await sendDraft();
    const fetched = stored();
    fetchCmssyRecord.mockResolvedValueOnce(fetched as never);

    const record = await getCmssyRecord(
      CONFIG,
      "product",
      { slug: "hub" },
      { preview: false },
    );

    expect(record).toBe(fetched);
    expect(headers).not.toHaveBeenCalled();
  });

  it("returns the stored record to a visitor without reading the request headers", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });
    await sendDraft();
    const fetched = stored();
    fetchCmssyRecord.mockResolvedValueOnce(fetched as never);

    await expect(
      getCmssyRecord(CONFIG, "product", { slug: "hub" }),
    ).resolves.toBe(fetched);
    expect(headers).not.toHaveBeenCalled();
  });

  it("applies a draft only for the language it asked the record in", async () => {
    await sendDraft("pl");
    const fetched = stored();
    fetchCmssyRecord.mockResolvedValue(fetched as never);

    const other = await getCmssyRecord(
      CONFIG,
      "product",
      { slug: "hub" },
      { locale: "en" },
    );
    const same = await getCmssyRecord(
      CONFIG,
      "product",
      { slug: "hub" },
      { locale: "pl" },
    );
    fetchCmssyRecord.mockResolvedValue(null);

    expect(other).toBe(fetched);
    expect(same?.data.title).toBe("Unsaved");
  });

  it("still answers null for a record that does not exist", async () => {
    await sendDraft();

    await expect(
      getCmssyRecord(CONFIG, "product", { slug: "nope" }),
    ).resolves.toBeNull();
    expect(headers).not.toHaveBeenCalled();
  });

  it("leaves a list of records as stored", async () => {
    await sendDraft();
    const list = { items: [stored()], total: 1, hasMore: false };
    fetchCmssyRecords.mockResolvedValueOnce(list as never);

    await expect(getCmssyRecords(CONFIG, "product")).resolves.toBe(list);
    expect(list.items[0]).toEqual(stored());
    expect(headers).not.toHaveBeenCalled();
  });
});
