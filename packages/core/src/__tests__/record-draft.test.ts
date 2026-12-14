import { describe, expect, it } from "vitest";
import { mintCmssyEditToken } from "../edit-token";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  CMSSY_RECORD_DRAFT_MAX_LENGTH,
  CMSSY_RECORD_DRAFT_PROXY_HEADER,
  CMSSY_RECORD_DRAFT_TOKEN_MAX_LENGTH,
  CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX,
  checkCmssyRecordDraft,
  cmssyRecordDraftDigest,
  cmssyRecordDraftHeaders,
  encodeCmssyRecordDraft,
  formatCmssyRecordDraftHeader,
  mintCmssyRecordDraftToken,
  overlayCmssyRecordDraft,
  parseCmssyRecordDraft,
  parseCmssyRecordDraftHeader,
  resolveCmssyRecordDraft,
  verifyCmssyRecordDraft,
} from "../record-draft";

const SECRET = "draft-secret-at-least-16-chars";
const NOW = 1_700_000_000_000;
const DRAFT = {
  recordId: "rec_1",
  locale: "pl",
  values: { title: "Zażółć gęślą jaźń 🚀", packaging: "" },
};

function encodeJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

describe("encodeCmssyRecordDraft / parseCmssyRecordDraft", () => {
  it("round-trips a draft, non-ASCII text included, as URL-safe text", () => {
    const payload = encodeCmssyRecordDraft(DRAFT);

    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(payload).toBe(encodeJson(DRAFT));
    expect(parseCmssyRecordDraft(payload)).toEqual(DRAFT);
  });

  it("keeps only the three contract fields", () => {
    const payload = encodeJson({ ...DRAFT, extra: 1 });

    expect(parseCmssyRecordDraft(payload)).toEqual(DRAFT);
  });

  it.each([
    ["nothing", ""],
    ["null", null],
    ["text that is not base64url", "a b+c/="],
    ["bytes that are not JSON", Buffer.from("{nope").toString("base64url")],
    ["an array", encodeJson([DRAFT])],
    ["a missing record id", encodeJson({ locale: "pl", values: {} })],
    ["a record id that is not text", encodeJson({ ...DRAFT, recordId: 1 })],
    ["a missing locale", encodeJson({ recordId: "rec_1", values: {} })],
    ["values that are not an object", encodeJson({ ...DRAFT, values: ["x"] })],
    ["a number value", encodeJson({ ...DRAFT, values: { price: 1 } })],
    ["an object value", encodeJson({ ...DRAFT, values: { specs: {} } })],
    ["a null value", encodeJson({ ...DRAFT, values: { title: null } })],
  ])("refuses %s", (_label, payload) => {
    expect(parseCmssyRecordDraft(payload)).toBeNull();
  });

  it("refuses a payload over the length bound", () => {
    const atBound = encodeCmssyRecordDraft({
      recordId: "r",
      locale: "en",
      values: { title: "x".repeat(3020) },
    });
    const overBound = encodeCmssyRecordDraft({
      recordId: "r",
      locale: "en",
      values: { title: "x".repeat(3021) },
    });

    expect(atBound.length).toBe(CMSSY_RECORD_DRAFT_MAX_LENGTH);
    expect(parseCmssyRecordDraft(atBound)).not.toBeNull();
    expect(overBound.length).toBeGreaterThan(CMSSY_RECORD_DRAFT_MAX_LENGTH);
    expect(parseCmssyRecordDraft(overBound)).toBeNull();
  });
});

describe("cmssyRecordDraftDigest", () => {
  it("is the sha256 hex of the payload text", async () => {
    await expect(cmssyRecordDraftDigest("abc")).resolves.toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("mintCmssyRecordDraftToken / verifyCmssyRecordDraft", () => {
  it("accepts the token minted for that payload and returns the draft with its digest", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyRecordDraftToken(SECRET, payload, {
      now: NOW,
    });

    await expect(
      verifyCmssyRecordDraft(payload, token, SECRET, { now: NOW + 1000 }),
    ).resolves.toEqual({
      draft: DRAFT,
      digest: await cmssyRecordDraftDigest(payload),
    });
  });

  it("mints a token that lives two minutes", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyRecordDraftToken(SECRET, payload, {
      now: NOW,
    });

    expect(Number(token.slice(0, token.indexOf(".")))).toBe(NOW + 120_000);
    await expect(
      verifyCmssyRecordDraft(payload, token, SECRET, { now: NOW + 119_000 }),
    ).resolves.not.toBeNull();
    await expect(
      verifyCmssyRecordDraft(payload, token, SECRET, { now: NOW + 120_000 }),
    ).resolves.toBeNull();
  });

  it("refuses a payload changed after signing", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyRecordDraftToken(SECRET, payload, {
      now: NOW,
    });
    const tampered = encodeCmssyRecordDraft({
      ...DRAFT,
      values: { title: "something else" },
    });

    await expect(
      verifyCmssyRecordDraft(tampered, token, SECRET, { now: NOW }),
    ).resolves.toBeNull();
  });

  it("refuses a token signed with another secret", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyRecordDraftToken(
      "some-other-draft-secret",
      payload,
      { now: NOW },
    );

    await expect(
      verifyCmssyRecordDraft(payload, token, SECRET, { now: NOW }),
    ).resolves.toBeNull();
  });

  it("refuses the raw draft secret", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);

    await expect(
      verifyCmssyRecordDraft(payload, SECRET, SECRET, { now: NOW }),
    ).resolves.toBeNull();
  });

  it("refuses an edit token that is not bound to the payload", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const urlToken = await mintCmssyEditToken(SECRET, {
      page: "cmssy:edit-url",
      ttlSeconds: 60,
      now: NOW,
    });
    const unbound = await mintCmssyEditToken(SECRET, {
      ttlSeconds: 60,
      now: NOW,
    });

    await expect(
      verifyCmssyRecordDraft(payload, urlToken, SECRET, { now: NOW }),
    ).resolves.toBeNull();
    await expect(
      verifyCmssyRecordDraft(payload, unbound, SECRET, { now: NOW }),
    ).resolves.toBeNull();
  });

  it("refuses a correctly signed token that expires more than five minutes ahead", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const page = `${CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX}${await cmssyRecordDraftDigest(payload)}`;
    const atCeiling = await mintCmssyEditToken(SECRET, {
      page,
      ttlSeconds: 300,
      now: NOW,
    });
    const overCeiling = await mintCmssyEditToken(SECRET, {
      page,
      ttlSeconds: 301,
      now: NOW,
    });

    await expect(
      verifyCmssyRecordDraft(payload, atCeiling, SECRET, { now: NOW }),
    ).resolves.not.toBeNull();
    await expect(
      verifyCmssyRecordDraft(payload, overCeiling, SECRET, { now: NOW }),
    ).resolves.toBeNull();
  });

  it("refuses a signed token whose payload is not a draft", async () => {
    const payload = Buffer.from(JSON.stringify({ recordId: "rec_1" })).toString(
      "base64url",
    );
    const token = await mintCmssyRecordDraftToken(SECRET, payload, {
      now: NOW,
    });

    await expect(
      verifyCmssyRecordDraft(payload, token, SECRET, { now: NOW }),
    ).resolves.toBeNull();
  });

  it.each([
    ["no payload", null, "1.ab"],
    ["no token", "e30", null],
  ])("refuses %s", async (_label, payload, token) => {
    await expect(
      verifyCmssyRecordDraft(payload, token, SECRET, { now: NOW }),
    ).resolves.toBeNull();
  });

  it("refuses everything when the site has no draft secret", async () => {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyRecordDraftToken(SECRET, payload, {
      now: NOW,
    });

    await expect(
      verifyCmssyRecordDraft(payload, token, "", { now: NOW }),
    ).resolves.toBeNull();
  });
});

describe("the one payload limit", () => {
  it("is 4096 characters, the bound the editor caps a draft at", () => {
    const long = encodeCmssyRecordDraft({
      recordId: "rec_1",
      locale: "pl",
      values: { title: "a".repeat(3200) },
    });

    expect(CMSSY_RECORD_DRAFT_MAX_LENGTH).toBe(4096);
    expect(long.length).toBeGreaterThan(4096);
    expect(long.length).toBeLessThan(8192);
    expect(parseCmssyRecordDraft(long)).toBeNull();
  });
});

describe("checkCmssyRecordDraft", () => {
  const payload = encodeCmssyRecordDraft(DRAFT);

  it("returns the draft and its digest for a payload with its own token", async () => {
    const token = await mintCmssyRecordDraftToken(SECRET, payload, {
      now: NOW,
    });

    await expect(
      checkCmssyRecordDraft(payload, token, SECRET, { now: NOW }),
    ).resolves.toEqual({
      ok: true,
      draft: DRAFT,
      digest: await cmssyRecordDraftDigest(payload),
    });
  });

  it("says why it refuses", async () => {
    const token = await mintCmssyRecordDraftToken(SECRET, payload, {
      now: NOW,
    });
    const reason = async (
      ...args: Parameters<typeof checkCmssyRecordDraft>
    ) => {
      const checked = await checkCmssyRecordDraft(...args);
      return checked.ok ? "ok" : checked.reason;
    };

    expect(await reason(payload, token, "", { now: NOW })).toBe("no-secret");
    expect(await reason(null, token, SECRET, { now: NOW })).toBe("malformed");
    expect(await reason(payload, "", SECRET, { now: NOW })).toBe("malformed");
    expect(await reason("%%%", token, SECRET, { now: NOW })).toBe("malformed");
    expect(await reason(payload, SECRET, SECRET, { now: NOW })).toBe(
      "token-invalid",
    );
    expect(
      await reason(payload, token, "another-secret-16-chars", { now: NOW }),
    ).toBe("token-invalid");
    expect(
      await reason(
        encodeCmssyRecordDraft({ ...DRAFT, locale: "en" }),
        token,
        SECRET,
        {
          now: NOW,
        },
      ),
    ).toBe("token-invalid");
    expect(await reason(payload, token, SECRET, { now: NOW + 121_000 })).toBe(
      "token-expired",
    );
  });

  it("calls a token expired only when the site's own secret signed it", async () => {
    const forged = await mintCmssyRecordDraftToken(
      "another-secret-16-chars",
      payload,
      { now: NOW },
    );

    const checked = await checkCmssyRecordDraft(payload, forged, SECRET, {
      now: NOW + 121_000,
    });

    expect(checked).toEqual({ ok: false, reason: "token-invalid" });
  });
});

describe("the request header a proxy hands to the render", () => {
  it("joins a token and a payload, and reads them back", () => {
    const header = formatCmssyRecordDraftHeader("abc_-", "1.ab");

    expect(header).toBe("1.ab abc_-");
    expect(parseCmssyRecordDraftHeader(header)).toEqual({
      token: "1.ab",
      payload: "abc_-",
    });
  });

  it.each([
    ["no payload", "", "1.ab"],
    ["no token", "abc", null],
    ["a payload over the bound", "a".repeat(4097), "1.ab"],
    ["a token over the bound", "abc", "a".repeat(257)],
    ["a payload that could split a header", "ab c", "1.ab"],
    ["a token that could split a header", "abc", "1.ab\r\nx: y"],
  ])("makes no header from %s", (_label, payload, token) => {
    expect(formatCmssyRecordDraftHeader(payload, token)).toBeNull();
  });

  it("takes both at the bound", () => {
    expect(CMSSY_RECORD_DRAFT_TOKEN_MAX_LENGTH).toBe(256);
    expect(
      formatCmssyRecordDraftHeader("a".repeat(4096), "b".repeat(256)),
    ).toBe(`${"b".repeat(256)} ${"a".repeat(4096)}`);
  });

  it.each([null, undefined, "", "abc", " abc", "1.ab ", "1.ab a b"])(
    "reads nothing from %j",
    (header) => {
      expect(parseCmssyRecordDraftHeader(header)).toBeNull();
    },
  );

  it("names the headers for an address: the proxy mark alone, with the draft, or a draft it could not carry", () => {
    const of = (query: string) =>
      cmssyRecordDraftHeaders(new URLSearchParams(query));

    expect(of("a=1")).toEqual({ [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1" });
    expect(of("cmssyDraft=abc&cmssyDraftToken=1.ab")).toEqual({
      [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1",
      [CMSSY_RECORD_DRAFT_HEADER]: "1.ab abc",
    });
    expect(of("cmssyDraft=abc")).toEqual({
      [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "malformed",
    });
    expect(of(`cmssyDraft=${"a".repeat(4097)}&cmssyDraftToken=1.ab`)).toEqual({
      [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "malformed",
    });
  });
});

describe("overlayCmssyRecordDraft", () => {
  it("lays values over text, an empty value and a missing one, never over another type or the prototype", () => {
    const record = {
      id: "rec_1",
      data: { title: "Old", packaging: null, price: 100, tags: ["a"] },
    };

    const laid = overlayCmssyRecordDraft(record, {
      values: JSON.parse(
        '{"title":"New","packaging":"Box","subtitle":"Fresh","price":"1","tags":"x","__proto__":"y"}',
      ) as Record<string, string>,
    });

    expect(laid).toEqual({
      record: {
        id: "rec_1",
        data: {
          title: "New",
          packaging: "Box",
          subtitle: "Fresh",
          price: 100,
          tags: ["a"],
        },
      },
      fields: ["title", "packaging", "subtitle"],
    });
    expect(record.data.title).toBe("Old");
  });

  it("has nothing to lay over a row whose data is not an object", () => {
    expect(overlayCmssyRecordDraft({ data: null }, { values: {} })).toBeNull();
    expect(overlayCmssyRecordDraft({ data: ["a"] }, { values: {} })).toBeNull();
  });
});

describe("resolveCmssyRecordDraft", () => {
  const record = { id: "rec_1", data: { title: "Old", price: 1 } };
  const payload = encodeCmssyRecordDraft({
    recordId: "rec_1",
    locale: "pl",
    values: { title: "New", price: "2" },
  });

  async function header(secret = SECRET, now = NOW) {
    const token = await mintCmssyRecordDraftToken(secret, payload, { now });
    return `${token} ${payload}`;
  }

  it("applies only explicitly enabled signed numeric fields", async () => {
    const input = {
      header: await header(),
      draftSecret: SECRET,
      now: NOW,
      numericFields: ["price"] as const,
    };
    const result = await resolveCmssyRecordDraft(record, input);
    expect(result.record.data).toEqual({ title: "New", price: 2 });
    expect(result.applied.fields).toEqual(["title", "price"]);
    expect(record.data.price).toBe(1);
    const other = await resolveCmssyRecordDraft(record, {
      ...input,
      locale: "en",
    });
    expect(other.record).toBe(record);
  });

  it("rejects numeric literal unions and malformed JavaScript options", () => {
    const target = { data: { price: 0 as 0 | 1, ice: 4, discount: 5 } };
    const draft = { values: { price: "2", ice: "99", discount: "0" } };
    const indexed: { data: { [key: string]: unknown; price: 0 | 1 } } = target;
    // @ts-expect-error an index signature cannot widen a declared field
    overlayCmssyRecordDraft(indexed, draft, ["price"]);
    // @ts-expect-error a signed amount could be outside the literal union
    overlayCmssyRecordDraft(target, draft, ["price"]);
    // @ts-expect-error JavaScript callers may supply a string by mistake
    expect(overlayCmssyRecordDraft(target, draft, "price")?.fields).toEqual([]);
    expect(
      overlayCmssyRecordDraft(target, draft, ["discount"])?.record.data,
    ).toEqual({ price: 0, ice: 4, discount: 0 });
  });

  it("allows numeric dictionaries and protects template index exceptions", () => {
    const prices: { data: { [key: string]: number; tax: number } } = {
      data: { price: 1, tax: 3 },
    };
    expect(
      overlayCmssyRecordDraft(prices, { values: { price: "2" } }, ["price"])
        ?.record.data.price,
    ).toBe(2);
    const row: {
      data: { [key: `amount_${string}`]: number; amount_usd: 0 | 1 } | null;
    } = { data: { amount_usd: 1 } };
    const draft = { values: { amount_usd: "5" } };
    // @ts-expect-error a template index does not widen a declared literal
    overlayCmssyRecordDraft(row, draft, ["amount_usd"]);
  });

  it("checks the selected key within mixed dictionaries", () => {
    const row: {
      data: { [key: `amount_${string}`]: number; amount_usd: 0 | 1 };
    } = { data: { amount_usd: 1, amount_eur: 4 } };
    const draft = { values: { amount_eur: "5" } };
    expect(overlayCmssyRecordDraft(row, draft, ["amount_eur"])?.fields).toEqual(
      ["amount_eur"],
    );
    const mixed: {
      data: {
        [key: string]: number;
        [key: `amount_${string}`]: number;
        enabled: 0 | 1;
        [key: number]: 0 | 1;
      };
    } = { data: { enabled: 1, amount_eur: 4, 0: 1 } };
    expect(
      overlayCmssyRecordDraft(mixed, draft, ["amount_eur"])?.fields,
    ).toEqual(["amount_eur"]);
    const indexed: { data: { [key: string]: number; [key: number]: 0 | 1 } } =
      mixed;
    // @ts-expect-error a numeric property is also accessible via its string key
    overlayCmssyRecordDraft(indexed, draft, ["0"]);
  });

  it("supports typed helpers without admitting overlapping index patterns", () => {
    const row = { data: { price: 1, fee: 2 } };
    const draft = { values: { price: "5" } };
    const choose = (price: boolean) =>
      overlayCmssyRecordDraft(row, draft, price ? ["price"] : ["fee"]);
    expect(choose(true)?.fields).toEqual(["price"]);
    const fields = (includeFee: boolean) =>
      includeFee ? (["price", "fee"] as const) : (["price"] as const);
    expect(overlayCmssyRecordDraft(row, draft, fields(false))?.fields).toEqual(["price"]);
    const selected: "price"[] = ["price"];
    expect(overlayCmssyRecordDraft(row, draft, [...selected, "fee"])?.fields).toEqual(["price"]);
    const textRow = { data: { title: "old" } };
    const bound = overlayCmssyRecordDraft.bind(null, textRow, {
      values: { title: "new" },
    });
    expect(bound()?.record.data).toEqual({ title: "new" });
    // @ts-expect-error an explicit price-only allowlist must not accept fee
    overlayCmssyRecordDraft<typeof row, "price">(row, draft, ["fee"]);
    enum Key {
      Price = "price",
    }
    expect(
      overlayCmssyRecordDraft(row, draft, [Key.Price, "fee"])?.record.data
        .price,
    ).toBe(5);
    const show = <K extends "price" | "fee">(key: K) =>
      overlayCmssyRecordDraft(row, draft, [key]);
    expect(show("price")?.record.data.price).toBe(5);
    expect(
      overlayCmssyRecordDraft<typeof row>(row, draft, ["price"])?.fields,
    ).toEqual(["price"]);
    const mixed: {
      data: { [key: string]: number; [key: `amount_${string}`]: 0 | 1 };
    } = { data: { amount_usd: 1 } };
    const key = "amount_usd" as `${string}_usd`;
    // @ts-expect-error a suffix pattern may intersect the restricted prefix
    overlayCmssyRecordDraft(mixed, draft, [key]);
  });

  it("retains record types through wrappers and infers mixed dictionary keys", () => {
    const wrap =
      <A extends unknown[], R>(fn: (...args: A) => R) =>
      (...args: A) =>
        fn(...args);
    const overlay = wrap(overlayCmssyRecordDraft);
    const draft = { values: { price: "5", fee: "1" } };
    enum Key {
      Price = "price",
    }
    const row: { data: { [key: string]: number; flag: 0 | 1 } } = {
      data: { price: 1, fee: 2, flag: 0 },
    };
    expect(
      overlayCmssyRecordDraft(row, draft, [Key.Price, "fee"])?.fields,
    ).toEqual(["price", "fee"]);
    const title: string | undefined = overlay({ data: { title: "ok" } }, draft)
      ?.record.data.title;
    expect(title).toBe("ok");
    // @ts-expect-error a wrapper cannot widen the flag
    overlay(row, draft, ["flag"]);
  });

  it("allows zero only for existing numbers in the opt-in list", () => {
    const target: { data: Record<string, unknown> } = {
      data: { price: 669, nullable: null, text: "669", stock: 25 },
    };
    const values = {
      price: "0",
      nullable: "1",
      text: "2",
      absent: "3",
      stock: "26",
    };
    const result = overlayCmssyRecordDraft(target, { values }, [
      "price",
      "nullable",
      "text",
      "absent",
    ]);
    expect(result?.fields).toEqual(["price"]);
    expect(result?.record.data).toEqual({ ...target.data, price: 0 });
  });

  it.each(["", "-1", "Infinity", "0x12", "1e400", "299,99", " 1"])(
    "keeps the original number for malformed amount %s",
    (price) => {
      const result = overlayCmssyRecordDraft(record, { values: { price } }, [
        "price",
      ]);
      expect(result?.fields).toEqual([]);
      expect(result?.record.data.price).toBe(1);
    },
  );

  it("lays a verified draft over the record and reports what it used", async () => {
    const resolved = await resolveCmssyRecordDraft(record, {
      header: await header(),
      proxy: "1",
      draftSecret: SECRET,
      locale: "pl",
      now: NOW,
    });

    expect(resolved).toEqual({
      record: { id: "rec_1", data: { title: "New", price: 1 } },
      applied: {
        digest: await cmssyRecordDraftDigest(payload),
        fields: ["title"],
      },
    });
  });

  it("returns the stored record with no reason when the proxy ran and sent no draft", async () => {
    const resolved = await resolveCmssyRecordDraft(record, {
      header: null,
      proxy: "1",
      draftSecret: SECRET,
    });

    expect(resolved.record).toBe(record);
    expect(resolved.applied).toEqual({ digest: null, fields: [] });
  });

  it("returns the stored record and the reason for every refusal", async () => {
    const good = await header();
    const reason = async (
      input: Partial<Parameters<typeof resolveCmssyRecordDraft>[1]>,
      target: { id: string; data: unknown } = record,
    ) => {
      const resolved = await resolveCmssyRecordDraft(target, {
        header: good,
        proxy: "1",
        draftSecret: SECRET,
        now: NOW,
        ...input,
      });
      expect(resolved.record).toBe(target);
      expect(resolved.applied.digest).toBeNull();
      expect(resolved.applied.fields).toEqual([]);
      return resolved.applied.reason;
    };

    expect(await reason({ header: null, proxy: null })).toBe("no-proxy");
    expect(await reason({ header: undefined, proxy: undefined })).toBe(
      "no-proxy",
    );
    expect(await reason({ header: null, proxy: "malformed" })).toBe(
      "malformed",
    );
    expect(await reason({ header: "not-a-header" })).toBe("malformed");
    expect(await reason({ draftSecret: "" })).toBe("no-secret");
    expect(
      await reason({ header: await header("another-secret-16-chars") }),
    ).toBe("token-invalid");
    expect(await reason({ now: NOW + 121_000 })).toBe("token-expired");
    expect(await reason({}, { id: "rec_2", data: {} })).toBe("other-record");
    expect(await reason({ locale: "en" })).toBe("other-locale");
    expect(await reason({}, { id: "rec_1", data: null })).toBe("no-data");
  });

  it("names the missing secret before any draft arrives, with or without the proxy mark", async () => {
    for (const proxy of ["1", null]) {
      const resolved = await resolveCmssyRecordDraft(record, {
        header: null,
        proxy,
        draftSecret: "",
      });

      expect(resolved.record).toBe(record);
      expect(resolved.applied).toEqual({
        digest: null,
        fields: [],
        reason: "no-secret",
      });
    }
  });

  it("needs no proxy mark when the draft header itself arrived", async () => {
    const resolved = await resolveCmssyRecordDraft(record, {
      header: await header(),
      draftSecret: SECRET,
      now: NOW,
    });

    expect(resolved.applied.fields).toEqual(["title"]);
  });
});
