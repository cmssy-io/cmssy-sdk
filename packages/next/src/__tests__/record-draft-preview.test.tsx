import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  cmssyRecordDraftDigest,
  encodeCmssyRecordDraft,
  mintCmssyRecordDraftToken,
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

import { applyCmssyRecordDraft } from "../record-draft";
import { CmssyRecordDraftPreview } from "../record-draft-preview";

const CONFIG = { draftSecret: "draft-secret-1234" };

interface Passed {
  editorOrigin?: string;
  applied?: { id: string; digest: string | null; fields: string[] };
}

async function rendered(editorOrigin?: string) {
  const element = (await CmssyRecordDraftPreview(
    editorOrigin === undefined ? {} : { editorOrigin },
  )) as ReactElement<Passed>;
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
    new Headers({ [CMSSY_RECORD_DRAFT_HEADER]: `${token} ${payload}` }),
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
    expect(element.props).toEqual({ editorOrigin: "https://www.cmssy.dev" });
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
    expect(element.props).toEqual({});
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
    headers.mockResolvedValue(new Headers());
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
