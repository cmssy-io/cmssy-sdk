import { describe, expect, it, vi, afterEach } from "vitest";
import {
  CMSSY_EDIT_URL_TOKEN_PAGE,
  cmssyEditCredentialMatches,
  isVerifiedEditUrl,
  isVerifiedPreviewUrl,
} from "../edit-request";
import { mintCmssyEditToken } from "../edit-token";

const SECRET = "draft-secret-at-least-16-chars";
const NOW = 1_700_000_000_000;

function editUrl(credential: string) {
  return new URL(
    `https://site.example/about?cmssyEdit=1&cmssySecret=${encodeURIComponent(credential)}`,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("cmssyEditCredentialMatches", () => {
  it("accepts the raw draft secret, so editors that still send it keep working", async () => {
    await expect(cmssyEditCredentialMatches(SECRET, SECRET)).resolves.toBe(true);
  });

  it("accepts an unexpired edit-url token minted from the draft secret", async () => {
    const token = await mintCmssyEditToken(SECRET, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
    });
    await expect(cmssyEditCredentialMatches(token, SECRET)).resolves.toBe(true);
  });

  it("refuses an expired edit-url token", async () => {
    vi.useFakeTimers({ now: NOW });
    const token = await mintCmssyEditToken(SECRET, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
      ttlSeconds: 60,
      now: NOW,
    });
    vi.setSystemTime(NOW + 61_000);
    await expect(cmssyEditCredentialMatches(token, SECRET)).resolves.toBe(
      false,
    );
  });

  it("refuses a token that claims to live longer than a day, so a fast editor clock cannot mint long-lived URL credentials", async () => {
    const token = await mintCmssyEditToken(SECRET, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
      ttlSeconds: 25 * 60 * 60,
    });
    await expect(cmssyEditCredentialMatches(token, SECRET)).resolves.toBe(
      false,
    );
  });

  it("accepts a token that lives exactly a day", async () => {
    vi.useFakeTimers({ now: NOW });
    const token = await mintCmssyEditToken(SECRET, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
      ttlSeconds: 24 * 60 * 60,
      now: NOW,
    });
    await expect(cmssyEditCredentialMatches(token, SECRET)).resolves.toBe(true);
  });

  it("refuses a block data token, which is bound to a page path", async () => {
    const token = await mintCmssyEditToken(SECRET, { page: "/about" });
    await expect(cmssyEditCredentialMatches(token, SECRET)).resolves.toBe(
      false,
    );
  });

  it("refuses a token signed with another secret", async () => {
    const token = await mintCmssyEditToken("another-draft-secret-xx", {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
    });
    await expect(cmssyEditCredentialMatches(token, SECRET)).resolves.toBe(
      false,
    );
  });

  it("refuses everything when the site has no draft secret", async () => {
    await expect(cmssyEditCredentialMatches("", "")).resolves.toBe(false);
  });

  it("signs the token the way the cmssy admin mints it", async () => {
    const token = await mintCmssyEditToken("s3cret-draft", {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
      ttlSeconds: 3600,
      now: NOW,
    });
    expect(token).toMatchInlineSnapshot(`"1700003600000.b040a1fdd3cbc8e33b4aaf4c7ad0cbcdc394fed78c237f02e4b3eb0cdeb58dbc"`);
  });
});

describe("isVerifiedEditUrl", () => {
  it("verifies an edit URL that carries a token instead of the secret", async () => {
    const token = await mintCmssyEditToken(SECRET, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
    });
    await expect(
      isVerifiedEditUrl(editUrl(token), { draftSecret: SECRET }),
    ).resolves.toBe(true);
  });

  it("still verifies the raw secret", async () => {
    await expect(
      isVerifiedEditUrl(editUrl(SECRET), { draftSecret: SECRET }),
    ).resolves.toBe(true);
  });

  it("refuses a wrong credential", async () => {
    await expect(
      isVerifiedEditUrl(editUrl("1700000000000.abcd"), { draftSecret: SECRET }),
    ).resolves.toBe(false);
  });
});

describe("isVerifiedPreviewUrl", () => {
  const previewUrl = (query: string) =>
    new URL(`https://site.example/p/hub?${query}`);

  it("accepts the preview flag with the draft secret", async () => {
    await expect(
      isVerifiedPreviewUrl(
        previewUrl(`cmssyPreview=1&cmssySecret=${SECRET}`),
        { draftSecret: SECRET },
      ),
    ).resolves.toBe(true);
  });

  it("accepts the preview flag with an edit-url token", async () => {
    const token = await mintCmssyEditToken(SECRET, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
    });
    await expect(
      isVerifiedPreviewUrl(
        previewUrl(`cmssyPreview=1&cmssySecret=${encodeURIComponent(token)}`),
        { draftSecret: SECRET },
      ),
    ).resolves.toBe(true);
  });

  it("refuses a wrong secret", async () => {
    await expect(
      isVerifiedPreviewUrl(
        previewUrl("cmssyPreview=1&cmssySecret=not-the-secret-at-all"),
        { draftSecret: SECRET },
      ),
    ).resolves.toBe(false);
  });

  it("refuses the right secret without the preview flag", async () => {
    await expect(
      isVerifiedPreviewUrl(previewUrl(`cmssySecret=${SECRET}`), {
        draftSecret: SECRET,
      }),
    ).resolves.toBe(false);
  });

  it("does not read the edit flag as a preview", async () => {
    await expect(
      isVerifiedPreviewUrl(previewUrl(`cmssyEdit=1&cmssySecret=${SECRET}`), {
        draftSecret: SECRET,
      }),
    ).resolves.toBe(false);
  });

  it("refuses everything when the site has no draft secret", async () => {
    await expect(
      isVerifiedPreviewUrl(previewUrl("cmssyPreview=1&cmssySecret="), {
        draftSecret: "",
      }),
    ).resolves.toBe(false);
  });
});
