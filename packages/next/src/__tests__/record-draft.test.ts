import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  CMSSY_RECORD_DRAFT_PROXY_HEADER,
  CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX,
  cmssyRecordDraftDigest,
  encodeCmssyRecordDraft,
  mintCmssyEditToken,
  mintCmssyRecordDraftToken,
  type CmssyRecordDraft,
} from "@cmssy/core";

const { draftMode, headers, scope } = vi.hoisted(() => ({
  draftMode: vi.fn(),
  headers: vi.fn(),
  scope: new Map<unknown, unknown>(),
}));

vi.mock("next/headers", () => ({ draftMode, headers }));
vi.mock("../per-request", () => ({
  perRequest:
    <T>(factory: () => T) =>
    () => {
      if (!scope.has(factory)) scope.set(factory, factory());
      return scope.get(factory) as T;
    },
}));

import {
  type ApplyCmssyRecordDraftOptions,
  applyCmssyRecordDraft,
  readAppliedCmssyRecordDraft,
  withCmssyRecordDraft,
} from "../record-draft";

const SECRET = "draft-secret-1234";
const CONFIG = { draftSecret: SECRET };
const DRAFT: CmssyRecordDraft = {
  recordId: "rec_1",
  locale: "pl",
  values: { title: "New title", packaging: "Box", subtitle: "Fresh" },
};

function stored() {
  return {
    id: "rec_1",
    slug: "hub",
    data: {
      title: "Old title",
      packaging: null,
      price: 100,
      specs: { weight: "1kg" },
    } as Record<string, unknown>,
  };
}

async function signed(draft = DRAFT, secret = SECRET, now?: number) {
  const payload = encodeCmssyRecordDraft(draft);
  const token = await mintCmssyRecordDraftToken(secret, payload, { now });
  return { payload, token };
}

function send(header: string | null) {
  headers.mockResolvedValue(
    new Headers({
      [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1",
      ...(header === null ? {} : { [CMSSY_RECORD_DRAFT_HEADER]: header }),
    }),
  );
}

async function sendSigned(draft = DRAFT) {
  const { payload, token } = await signed(draft);
  send(`${token} ${payload}`);
  return { payload, token };
}

beforeEach(() => {
  scope.clear();
  draftMode.mockReset();
  headers.mockReset();
  draftMode.mockResolvedValue({ isEnabled: true });
});

describe("applyCmssyRecordDraft", () => {
  it("lays the verified values over text, an empty value and a missing one, and leaves the fetched record as it was", async () => {
    await sendSigned();
    const record = stored();

    const shown = await applyCmssyRecordDraft(CONFIG, record);

    expect(shown).toEqual({
      id: "rec_1",
      slug: "hub",
      data: {
        title: "New title",
        packaging: "Box",
        subtitle: "Fresh",
        price: 100,
        specs: { weight: "1kg" },
      },
    });
    expect(record).toEqual(stored());
    expect(shown).not.toBe(record);
  });

  it("preserves locale-only options and supports nullable records", async () => {
    const options: ApplyCmssyRecordDraftOptions = { locale: "pl" };
    await sendSigned({ ...DRAFT, values: { price: "299.99" } });
    const row: { id: string; data: { price: number } | null } = {
      id: DRAFT.recordId,
      data: { price: 669 },
    };
    expect(await applyCmssyRecordDraft(CONFIG, row, options)).toEqual(row);
    const shown = await withCmssyRecordDraft(CONFIG, row, {
      ...options,
      numericFields: ["price"],
    });
    expect(shown.record.data?.price).toBe(299.99);
  });

  it("previews a signed decimal price without changing the catalog or inventory", async () => {
    await sendSigned({
      ...DRAFT,
      values: { price: "299.99", inventory: "26" },
    });
    const product = { id: DRAFT.recordId, data: { price: 669, inventory: 25 } };
    const shown = await applyCmssyRecordDraft(CONFIG, product, {
      locale: "pl",
      numericFields: ["price"],
    });
    expect(shown.data).toEqual({ price: 299.99, inventory: 25 });
    expect(product.data.price).toBe(669);
    expect(readAppliedCmssyRecordDraft().fields).toEqual(["price"]);
  });

  it("by default never replaces a number, a boolean, a list or an object", async () => {
    await sendSigned({
      recordId: "rec_1",
      locale: "pl",
      values: {
        price: "1",
        active: "yes",
        tags: "none",
        specs: "gone",
        title: "New title",
      },
    });
    const record = {
      id: "rec_1",
      data: {
        price: 100,
        active: false,
        tags: ["a"],
        specs: { weight: "1kg" },
        title: "Old title",
      },
    };

    const shown = await applyCmssyRecordDraft(CONFIG, record);

    expect(shown.data).toEqual({ ...record.data, title: "New title" });
    expect(readAppliedCmssyRecordDraft().fields).toEqual(["title"]);
  });

  it("does not let a value reach the record's prototype", async () => {
    const payload = Buffer.from(
      '{"recordId":"rec_1","locale":"pl","values":{"__proto__":"x","title":"New title"}}',
    ).toString("base64url");
    const token = await mintCmssyRecordDraftToken(SECRET, payload);
    send(`${token} ${payload}`);

    const shown = await applyCmssyRecordDraft(CONFIG, stored());

    expect(shown.data.title).toBe("New title");
    expect(Object.keys(shown.data)).not.toContain("__proto__");
    expect(readAppliedCmssyRecordDraft().fields).toEqual(["title"]);
  });

  it("returns the fetched record untouched while draft mode is off, without reading the request headers", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });
    await sendSigned();
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
    expect(headers).not.toHaveBeenCalled();
  });

  it("reads draft mode before the request headers", async () => {
    await sendSigned();

    await applyCmssyRecordDraft(CONFIG, stored());

    expect(draftMode.mock.invocationCallOrder[0]).toBeLessThan(
      headers.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("returns the fetched record when draft mode cannot be read", async () => {
    draftMode.mockRejectedValue(new Error("outside a request scope"));
    await sendSigned();
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
    expect(headers).not.toHaveBeenCalled();
  });

  it("returns the fetched record when the request headers cannot be read", async () => {
    headers.mockRejectedValue(new Error("headers() inside use cache"));
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
  });

  it("returns the fetched record when the request carries no draft", async () => {
    send(null);
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
    expect(readAppliedCmssyRecordDraft()).toEqual({ digest: null, fields: [] });
  });

  it("verifies the token itself: a header with a payload and no valid token changes nothing", async () => {
    const { payload } = await signed();
    const record = stored();

    for (const header of [payload, ` ${payload}`, `1.ab ${payload}`]) {
      send(header);
      await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
    }
    expect(readAppliedCmssyRecordDraft()).toMatchObject({
      digest: null,
      fields: [],
    });
  });

  it("refuses a token signed with another secret", async () => {
    const { payload, token } = await signed(DRAFT, "another-draft-secret-1");
    send(`${token} ${payload}`);
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
  });

  it("refuses an expired token", async () => {
    const { payload, token } = await signed(
      DRAFT,
      SECRET,
      Date.now() - 121_000,
    );
    send(`${token} ${payload}`);
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
  });

  it("refuses the raw draft secret in place of a token", async () => {
    const { payload } = await signed();
    send(`${SECRET} ${payload}`);
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
  });

  it("refuses a correctly signed token that lives longer than five minutes", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyEditToken(SECRET, {
      page: `${CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX}${await cmssyRecordDraftDigest(payload)}`,
      ttlSeconds: 600,
    });
    send(`${token} ${payload}`);
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
  });

  it("refuses a payload changed after it was signed", async () => {
    const { token } = await signed();
    const tampered = encodeCmssyRecordDraft({
      ...DRAFT,
      values: { title: "Injected" },
    });
    send(`${token} ${tampered}`);
    const record = stored();

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
  });

  it("leaves a different record alone and reports nothing applied", async () => {
    await sendSigned();
    const record = { ...stored(), id: "rec_2" };

    await expect(applyCmssyRecordDraft(CONFIG, record)).resolves.toBe(record);
    expect(readAppliedCmssyRecordDraft()).toEqual({
      digest: null,
      fields: [],
      reason: "other-record",
    });
  });

  it("applies only to the language the caller names, when it names one", async () => {
    await sendSigned();
    const record = stored();

    await expect(
      applyCmssyRecordDraft(CONFIG, record, { locale: "en" }),
    ).resolves.toBe(record);
    expect(
      (await applyCmssyRecordDraft(CONFIG, record, { locale: "pl" })).data
        .title,
    ).toBe("New title");
  });

  it("leaves a row whose data is not an object alone", async () => {
    await sendSigned();
    const row = { id: "rec_1", data: null };
    const list = { id: "rec_1", data: ["a"] };

    await expect(applyCmssyRecordDraft(CONFIG, row)).resolves.toBe(row);
    await expect(applyCmssyRecordDraft(CONFIG, list)).resolves.toBe(list);
  });

  it("changes nothing on a site without a draft secret", async () => {
    await sendSigned();
    const record = stored();

    await expect(
      applyCmssyRecordDraft({ draftSecret: "" }, record),
    ).resolves.toBe(record);
  });
});

describe("readAppliedCmssyRecordDraft", () => {
  it("names the payload the request used and every field laid over so far", async () => {
    const { payload } = await sendSigned();

    await applyCmssyRecordDraft(CONFIG, {
      id: "rec_1",
      data: { title: "a", packaging: 1, subtitle: 2 },
    });
    expect(readAppliedCmssyRecordDraft().fields).toEqual(["title"]);
    await applyCmssyRecordDraft(CONFIG, {
      id: "rec_1",
      data: { title: "a", packaging: "b", subtitle: 3 },
    });

    expect(readAppliedCmssyRecordDraft()).toEqual({
      digest: await cmssyRecordDraftDigest(payload),
      fields: ["title", "packaging"],
    });
  });

  it("starts empty for every request", async () => {
    await sendSigned();
    await applyCmssyRecordDraft(CONFIG, stored());
    scope.clear();

    expect(readAppliedCmssyRecordDraft()).toEqual({
      digest: null,
      fields: [],
      reason: "not-applied",
    });
  });
});

describe("withCmssyRecordDraft", () => {
  it("returns the record to render and what was applied, in one answer", async () => {
    const { payload } = await sendSigned();

    const { record, applied } = await withCmssyRecordDraft(CONFIG, stored());

    expect(record.data.title).toBe("New title");
    expect(applied).toEqual({
      digest: await cmssyRecordDraftDigest(payload),
      fields: ["title", "packaging", "subtitle"],
    });
  });

  it("names no reason when the proxy ran and the request carried no draft", async () => {
    send(null);

    const { applied } = await withCmssyRecordDraft(CONFIG, stored());

    expect(applied).toEqual({ digest: null, fields: [] });
  });

  it("says why the stored record came back", async () => {
    const record = stored();
    const reason = async (
      config = CONFIG,
      options: { locale?: string } = {},
      target: { id: string; data: unknown } = record,
    ) => {
      const resolved = await withCmssyRecordDraft(config, target, options);
      expect(resolved.record).toBe(target);
      return resolved.applied.reason;
    };

    draftMode.mockResolvedValue({ isEnabled: false });
    expect(await reason()).toBe("draft-mode-off");
    draftMode.mockRejectedValue(new Error("outside a request scope"));
    expect(await reason()).toBe("draft-mode-off");
    draftMode.mockResolvedValue({ isEnabled: true });

    headers.mockRejectedValue(new Error("headers() inside use cache"));
    expect(await reason()).toBe("headers-unavailable");

    headers.mockResolvedValue(new Headers());
    expect(await reason()).toBe("no-proxy");

    headers.mockResolvedValue(
      new Headers({ [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "malformed" }),
    );
    expect(await reason()).toBe("malformed");

    const expired = await signed(DRAFT, SECRET, Date.now() - 121_000);
    send(`${expired.token} ${expired.payload}`);
    expect(await reason()).toBe("token-expired");

    const forged = await signed(DRAFT, "another-draft-secret-1");
    send(`${forged.token} ${forged.payload}`);
    expect(await reason()).toBe("token-invalid");

    await sendSigned();
    expect(await reason({ draftSecret: "" })).toBe("no-secret");
    expect(await reason(CONFIG, { locale: "en" })).toBe("other-locale");
    expect(await reason(CONFIG, {}, { id: "rec_2", data: {} })).toBe(
      "other-record",
    );
    expect(await reason(CONFIG, {}, { id: "rec_1", data: null })).toBe(
      "no-data",
    );
  });

  it("keeps the request's report on what an earlier call applied when a later record is another one", async () => {
    const { payload } = await sendSigned();

    await withCmssyRecordDraft(CONFIG, stored());
    await withCmssyRecordDraft(CONFIG, { id: "rec_2", data: {} });

    expect(readAppliedCmssyRecordDraft()).toEqual({
      digest: await cmssyRecordDraftDigest(payload),
      fields: ["title", "packaging", "subtitle"],
    });
  });
});

describe("a refusal in development", () => {
  const env = process.env.NODE_ENV;

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.env.NODE_ENV = env;
  });

  async function fresh() {
    vi.resetModules();
    return import("../record-draft");
  }

  it("is named once on the server console, with what to fix", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { withCmssyRecordDraft: resolve } = await fresh();
    headers.mockResolvedValue(new Headers());

    await resolve(CONFIG, stored());
    await resolve(CONFIG, stored());

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("createCmssyProxy");
    expect(warn.mock.calls[0]?.[0]).toContain("config.matcher");

    headers.mockRejectedValue(new Error("headers() inside use cache"));
    await resolve(CONFIG, stored());

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[1]?.[0]).toContain("use cache");
  });

  it("stays quiet for a request without a draft, another record and a visit outside draft mode", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { withCmssyRecordDraft: resolve } = await fresh();

    send(null);
    await resolve(CONFIG, stored());
    await sendSigned();
    await resolve(CONFIG, { id: "rec_2", data: {} });
    draftMode.mockResolvedValue({ isEnabled: false });
    await resolve(CONFIG, stored());

    expect(warn).not.toHaveBeenCalled();
  });

  it("is never printed in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { withCmssyRecordDraft: resolve } = await fresh();
    headers.mockResolvedValue(new Headers());

    await resolve(CONFIG, stored());

    expect(warn).not.toHaveBeenCalled();
  });
});
