import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  CMSSY_RECORD_DRAFT_PROXY_HEADER,
  cmssyRecordDraftDigest,
  encodeCmssyRecordDraft,
  mintCmssyRecordDraftToken,
  type CmssyRecordDraftResult,
} from "@cmssy/core";

const { draftMode, headers, scope, RecordPreview } = vi.hoisted(() => ({
  draftMode: vi.fn(),
  headers: vi.fn(),
  scope: new Map<unknown, unknown>(),
  RecordPreview: () => null,
}));

vi.mock("next/headers", () => ({ draftMode, headers }));
vi.mock("@cmssy/next/client", () => ({ CmssyRecordPreview: RecordPreview }));
vi.mock("../per-request", () => ({
  perRequest:
    <T,>(factory: () => T) =>
    () => {
      if (!scope.has(factory)) scope.set(factory, factory());
      return scope.get(factory) as T;
    },
}));

import {
  applyCmssyRecordDraft,
  withCmssyRecordDraft,
} from "../record-draft";
import { CmssyRecordDraftPreview } from "../record-draft-preview";

const CONFIG = { draftSecret: "draft-secret-1234" };

interface Passed {
  editorOrigin?: string;
  applied?: {
    id: string;
    digest: string | null;
    fields: string[];
    reason?: string;
  };
}

async function rendered(
  editorOrigin?: string,
  applied?: CmssyRecordDraftResult,
) {
  const element = (await CmssyRecordDraftPreview({
    ...(editorOrigin === undefined ? {} : { editorOrigin }),
    ...(applied === undefined ? {} : { applied }),
  })) as ReactElement<Passed>;
  return element;
}

async function sendDraft() {
  const payload = encodeCmssyRecordDraft({
    recordId: "rec_1",
    locale: "pl",
    values: { title: "Unsaved" },
  });
  const token = await mintCmssyRecordDraftToken(CONFIG.draftSecret, payload);
  headers.mockResolvedValue(
    new Headers({
      [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1",
      [CMSSY_RECORD_DRAFT_HEADER]: `${token} ${payload}`,
    }),
  );
  return payload;
}

beforeEach(() => {
  scope.clear();
  draftMode.mockReset();
  headers.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CmssyRecordDraftPreview", () => {
  it("renders the client record preview with nothing request-bound while draft mode is off", async () => {
    draftMode.mockResolvedValue({ isEnabled: false });
    const uuid = vi.spyOn(crypto, "randomUUID");
    const random = vi.spyOn(Math, "random");
    const now = vi.spyOn(Date, "now");

    const element = await rendered("https://www.cmssy.dev");

    expect(element.type).toBe(RecordPreview);
    expect(element.props).toEqual({
      editorOrigin: "https://www.cmssy.dev",
      outsideDraftMode: true,
    });
    expect(headers).not.toHaveBeenCalled();
    expect(uuid).not.toHaveBeenCalled();
    expect(random).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
  });

  it("renders it the same way where draft mode cannot be read", async () => {
    draftMode.mockRejectedValue(new Error("outside a request scope"));
    const uuid = vi.spyOn(crypto, "randomUUID");

    const element = await rendered();

    expect(element.type).toBe(RecordPreview);
    expect(element.props).toEqual({ outsideDraftMode: true });
    expect(uuid).not.toHaveBeenCalled();
  });

  it("passes what the request applied, under an id that is new on every render", async () => {
    draftMode.mockResolvedValue({ isEnabled: true });
    const payload = await sendDraft();
    await applyCmssyRecordDraft(CONFIG, {
      id: "rec_1",
      data: { title: "Stored" },
    });

    const first = await rendered("https://www.cmssy.dev");
    const second = await rendered("https://www.cmssy.dev");

    expect(first.type).toBe(RecordPreview);
    expect(first.props).toEqual({
      editorOrigin: "https://www.cmssy.dev",
      applied: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        digest: await cmssyRecordDraftDigest(payload),
        fields: ["title"],
      },
    });
    expect(second.props.applied?.id).not.toBe(first.props.applied?.id);
  });

  it("reports that nothing was applied when draft mode is on and the request carried no draft", async () => {
    draftMode.mockResolvedValue({ isEnabled: true });
    headers.mockResolvedValue(
      new Headers({ [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1" }),
    );
    await applyCmssyRecordDraft(CONFIG, {
      id: "rec_1",
      data: { title: "Stored" },
    });

    const element = await rendered();

    expect(element.props.applied).toEqual({
      id: expect.any(String),
      digest: null,
      fields: [],
    });
  });
});

describe("CmssyRecordDraftPreview and the order of a render", () => {
  const STORED = { id: "rec_1", data: { title: "Stored" } };

  it("reports what the page hands it, however early it renders", async () => {
    draftMode.mockResolvedValue({ isEnabled: true });
    const payload = await sendDraft();
    const pending = withCmssyRecordDraft(CONFIG, STORED);
    scope.clear();

    const element = await rendered(undefined, (await pending).applied);

    expect(element.props.applied).toEqual({
      id: expect.any(String),
      digest: await cmssyRecordDraftDigest(payload),
      fields: ["title"],
    });
  });

  it("does not claim that nothing was applied when it renders before the page applied the draft", async () => {
    draftMode.mockResolvedValue({ isEnabled: true });
    await sendDraft();

    const early = await rendered();
    await applyCmssyRecordDraft(CONFIG, STORED);
    const late = await rendered();

    expect(early.props.applied).toBeUndefined();
    expect(late.props.applied).toMatchObject({ fields: ["title"] });
  });
});

describe("CmssyRecordDraftPreview on a site wired half-way", () => {
  const STORED = { id: "rec_1", data: { title: "Stored" } };
  const env = process.env.NODE_ENV;

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env.NODE_ENV = env;
  });

  async function freshly() {
    vi.resetModules();
    const draft = await import("../record-draft");
    const preview = await import("../record-draft-preview");
    return {
      resolve: draft.withCmssyRecordDraft,
      render: async (
        applied?: CmssyRecordDraftResult,
      ) =>
        (await preview.CmssyRecordDraftPreview(
          applied === undefined ? {} : { applied },
        )) as ReactElement<Passed>,
    };
  }

  it("does not announce drafts, and says what is missing, when the proxy did not handle the request", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    draftMode.mockResolvedValue({ isEnabled: true });
    headers.mockResolvedValue(new Headers());
    const { resolve, render } = await freshly();

    const { applied } = await resolve(CONFIG, STORED);
    const withProp = await render(applied);
    const fromStore = await render();

    expect(applied.reason).toBe("no-proxy");
    expect(withProp.props.applied).toBeUndefined();
    expect(fromStore.props.applied).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("createCmssyProxy");
  });

  it("does not announce drafts, and says what is missing, when the page never applied one", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    draftMode.mockResolvedValue({ isEnabled: true });
    headers.mockResolvedValue(
      new Headers({ [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1" }),
    );
    const { render } = await freshly();

    const element = await render();

    expect(element.props.applied).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("withCmssyRecordDraft");
  });

  it("does not announce drafts on a site without a draft secret, on the first render already", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    draftMode.mockResolvedValue({ isEnabled: true });
    headers.mockResolvedValue(
      new Headers({ [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1" }),
    );
    const { resolve, render } = await freshly();

    const { applied } = await resolve({ draftSecret: "" }, STORED);
    const element = await render(applied);

    expect(applied.reason).toBe("no-secret");
    expect(element.props.applied).toBeUndefined();
    expect(warn.mock.calls[0]?.[0]).toContain("CMSSY_DRAFT_SECRET");
  });

  it("does not announce drafts where the apply call cannot read the request", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    draftMode.mockResolvedValue({ isEnabled: true });
    headers.mockRejectedValue(new Error("headers() inside use cache"));
    const { resolve, render } = await freshly();

    const element = await render((await resolve(CONFIG, STORED)).applied);

    expect(element.props.applied).toBeUndefined();
    expect(warn.mock.calls[0]?.[0]).toContain("use cache");
  });

  it("announces drafts and passes the reason on when the wiring is whole and one draft is refused", async () => {
    draftMode.mockResolvedValue({ isEnabled: true });
    await sendDraft();

    const { applied } = await withCmssyRecordDraft(CONFIG, STORED, {
      locale: "en",
    });
    const element = await rendered(undefined, applied);

    expect(element.props.applied).toEqual({
      id: expect.any(String),
      digest: null,
      fields: [],
      reason: "other-locale",
    });
  });
});

describe("CmssyRecordDraftPreview in the published package", () => {
  const source = (path: string) =>
    readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

  it("reaches the client component through the client entry, which the server bundle leaves outside", () => {
    expect(source("src/record-draft-preview.tsx")).toContain(
      'from "@cmssy/next/client";',
    );
    expect(source("src/record-draft-preview.tsx")).not.toContain("./client");
    expect(source("tsup.config.ts")).toContain('"@cmssy/next/client",');
  });
});
