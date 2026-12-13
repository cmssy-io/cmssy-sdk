import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CMSSY_RECORD_DRAFT_HEADER,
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
  applyCmssyRecordDraft,
  readAppliedCmssyRecordDraft,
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
    new Headers(header === null ? {} : { [CMSSY_RECORD_DRAFT_HEADER]: header }),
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

  it("never replaces a number, a boolean, a list or an object", async () => {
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
    expect(readAppliedCmssyRecordDraft()).toEqual({ digest: null, fields: [] });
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
    expect(readAppliedCmssyRecordDraft()).toEqual({ digest: null, fields: [] });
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

    expect(readAppliedCmssyRecordDraft()).toEqual({ digest: null, fields: [] });
  });
});
