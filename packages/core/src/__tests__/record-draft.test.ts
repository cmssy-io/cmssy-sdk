import { describe, expect, it } from "vitest";
import { mintCmssyEditToken } from "../edit-token";
import {
  CMSSY_RECORD_DRAFT_MAX_LENGTH,
  CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX,
  cmssyRecordDraftDigest,
  encodeCmssyRecordDraft,
  mintCmssyRecordDraftToken,
  parseCmssyRecordDraft,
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
      values: { title: "x".repeat(6092) },
    });
    const overBound = encodeCmssyRecordDraft({
      recordId: "r",
      locale: "en",
      values: { title: "x".repeat(6093) },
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
