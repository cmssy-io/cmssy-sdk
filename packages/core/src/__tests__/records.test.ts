import { describe, expect, it } from "vitest";
import {
  fetchCmssyRecord,
  fetchCmssyRecords,
  getCmssyRecord,
  getCmssyRecords,
} from "../data/records";

const SECRET = "draft-secret-at-least-16-chars";

const config = {
  apiUrl: "https://api.test/graphql",
  org: "acme",
  workspaceSlug: "ws",
  draftSecret: SECRET,
};

const HUB = {
  id: "r1",
  modelId: "m1",
  data: { slug: "hub" },
  status: "draft",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

interface Call {
  url: string;
  query: string;
  variables: Record<string, unknown>;
}

function recordsApi(items: unknown[]) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    calls.push({ url: String(url), ...body });
    const data = body.query.includes("siteConfig")
      ? { public: { siteConfig: { workspaceId: "w1" } } }
      : {
          public: {
            model: {
              records: { items, total: items.length, hasMore: false },
            },
          },
        };
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const recordCalls = () =>
    calls.filter((call) => call.query.includes("PublicModelRecords"));
  return { fetch: fetch as never, recordCalls };
}

describe("fetchCmssyRecords", () => {
  it("asks the delivery API for published records only by default", async () => {
    const api = recordsApi([HUB]);

    const list = await fetchCmssyRecords(config, "product", {
      fetch: api.fetch,
      filter: { slug: "hub" },
      limit: 5,
    });

    expect(list.items).toEqual([HUB]);
    const [call] = api.recordCalls();
    expect(call?.url).toBe("https://api.test/public/acme/ws/graphql");
    expect(call?.variables).toMatchObject({
      modelSlug: "product",
      filter: { slug: "hub" },
      limit: 5,
      previewSecret: null,
    });
  });

  it("sends the draft secret when a preview is asked for", async () => {
    const api = recordsApi([HUB]);

    await fetchCmssyRecords(config, "product", {
      fetch: api.fetch,
      preview: true,
    });

    expect(api.recordCalls()[0]?.variables.previewSecret).toBe(SECRET);
  });

  it("never puts the preview flag itself into the query variables", async () => {
    const api = recordsApi([]);

    await fetchCmssyRecords(config, "product", {
      fetch: api.fetch,
      preview: true,
    });

    expect(api.recordCalls()[0]?.variables).not.toHaveProperty("preview");
    expect(api.recordCalls()[0]?.variables).not.toHaveProperty("fetch");
  });
});

describe("fetchCmssyRecord", () => {
  it("returns the first match and asks for one record", async () => {
    const api = recordsApi([HUB]);

    const record = await fetchCmssyRecord(
      config,
      "product",
      { slug: "hub" },
      { fetch: api.fetch },
    );

    expect(record).toEqual(HUB);
    expect(api.recordCalls()[0]?.variables).toMatchObject({
      filter: { slug: "hub" },
      limit: 1,
    });
  });

  it("returns null when nothing matches", async () => {
    const api = recordsApi([]);

    await expect(
      fetchCmssyRecord(config, "product", { slug: "x" }, { fetch: api.fetch }),
    ).resolves.toBeNull();
  });
});

describe("getCmssyRecord (request-based adapters)", () => {
  const request = (query: string) => ({
    url: `https://site.example/p/hub${query}`,
  });

  it("previews when the request URL carries a verified preview credential", async () => {
    const api = recordsApi([HUB]);

    await getCmssyRecord(
      config,
      request(`?cmssyPreview=1&cmssySecret=${SECRET}`),
      "product",
      { slug: "hub" },
      { fetch: api.fetch },
    );

    expect(api.recordCalls()[0]?.variables.previewSecret).toBe(SECRET);
  });

  it("stays published for a visitor", async () => {
    const api = recordsApi([HUB]);

    await getCmssyRecord(
      config,
      request(""),
      "product",
      { slug: "hub" },
      { fetch: api.fetch },
    );

    expect(api.recordCalls()[0]?.variables.previewSecret).toBeNull();
  });

  it("stays published when the credential is forged", async () => {
    const api = recordsApi([HUB]);

    await getCmssyRecords(
      config,
      request("?cmssyPreview=1&cmssySecret=guessed-secret-0000"),
      "product",
      { fetch: api.fetch },
    );

    expect(api.recordCalls()[0]?.variables.previewSecret).toBeNull();
  });

  it("retries a throttled read by default, and not when the caller turns retries off", async () => {
    const throttledOnce = () => {
      const api = recordsApi([HUB]);
      let throttled = false;
      const fetch = async (url: string | URL, init?: RequestInit) => {
        const isRecords = String(init?.body).includes("PublicModelRecords");
        if (isRecords && !throttled) {
          throttled = true;
          return new Response("{}", {
            status: 429,
            headers: { "retry-after": "0" },
          });
        }
        return (api.fetch as unknown as typeof globalThis.fetch)(url, init);
      };
      return fetch as never;
    };

    await expect(
      getCmssyRecords(config, request(""), "product", {
        fetch: throttledOnce(),
      }),
    ).resolves.toMatchObject({ items: [HUB] });
    await expect(
      getCmssyRecord(
        config,
        request(""),
        "product",
        { slug: "hub" },
        { fetch: throttledOnce() },
      ),
    ).resolves.toEqual(HUB);
    await expect(
      getCmssyRecords(config, request(""), "product", {
        fetch: throttledOnce(),
        retry: false,
      }),
    ).rejects.toThrow();
  });

  it("lets the caller refuse a preview even on a verified URL", async () => {
    const api = recordsApi([HUB]);

    await getCmssyRecords(
      config,
      request(`?cmssyPreview=1&cmssySecret=${SECRET}`),
      "product",
      { fetch: api.fetch, preview: false },
    );

    expect(api.recordCalls()[0]?.variables.previewSecret).toBeNull();
  });
});
