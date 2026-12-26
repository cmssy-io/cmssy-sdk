import { getOperationAST, parse } from "graphql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as commerce from "../commerce";
import { CMSSY_DELIVERY_OPERATIONS } from "../data/delivery-operations";
import {
  SDK_OPERATIONS,
  resetWorkspaceIdWarnings,
  warnWorkspaceIdDeclared,
} from "../data/workspace-id-warning";
import * as root from "../index";
import * as internal from "../internal";
import * as locale from "../internal/locale";
import * as preflight from "../preflight";
import * as testing from "../testing";

const { createClient, createCmssyClient } = root;
const config = { org: "acme", workspaceSlug: "blog" };
const named =
  "query Posts($workspaceId:String!){public{model{definitions(workspaceId:$workspaceId){slug}}}}";
const other =
  "mutation Clear($workspaceId:ID!){cart{clear(workspaceId:$workspaceId){id}}}";
const anonymous =
  "query($workspaceId:String!){public{model{definitions(workspaceId:$workspaceId){slug}}}}";
const commented = `# query Old($workspaceId: String!)
  # mutation Older
query Current($workspaceId:String!){public{model{definitions(workspaceId:$workspaceId){slug}}}}`;

const fetch: root.FetchLike = async () =>
  Response.json({
    data: {
      public: {
        siteConfig: { workspaceId: "demo" },
        model: {
          definitions: [],
          records: { items: [], total: 0, hasMore: false, nextCursor: null },
        },
      },
      cart: { clear: { id: "cart" } },
    },
  });

function warnings() {
  return vi.mocked(console.warn).mock.calls.map(([message]) => String(message));
}

beforeEach(() => {
  resetWorkspaceIdWarnings();
  internal.clearWorkspaceIdCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a caller's document that declares $workspaceId, in development", () => {
  beforeEach(() => void vi.stubEnv("NODE_ENV", "development"));

  it("is named once however often the v20 client sends it", async () => {
    const cms = createClient({ ...config, fetch });
    for (let sent = 0; sent < 100; sent++) await cms.graphql.query(named);
    expect(warnings()).toEqual([
      "cmssy: Posts declares $workspaceId. The delivery route already names the workspace, so the variable and its workspaceId argument can be removed.",
    ]);
  });

  it("is named once per operation, on a read and on a write", async () => {
    const cms = createClient({ ...config, fetch });
    await cms.graphql.query(named);
    await cms.graphql.mutate(other);
    await cms.with({ locale: "pl" }).graphql.mutate(other);
    expect(warnings().map((message) => message.split(" ")[1])).toEqual([
      "Posts",
      "Clear",
    ]);
  });

  it("is named once however often queryScoped sends it", async () => {
    const client = createCmssyClient(config);
    for (let sent = 0; sent < 100; sent++)
      await client.queryScoped(named, {}, { fetch });
    await createCmssyClient(config).queryScoped(named, {}, { fetch });
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toContain("cmssy: Posts declares $workspaceId.");
  });

  it("is called an anonymous operation, once for each text", async () => {
    const cms = createClient({ ...config, fetch });
    await cms.graphql.query(anonymous);
    await cms.graphql.query(anonymous);
    await cms.graphql.query(anonymous + " ");
    expect(warnings().map((message) => message.split(" declares ")[0])).toEqual(
      ["cmssy: an anonymous operation", "cmssy: an anonymous operation"],
    );
  });

  it.each([
    ["not by one in a comment line", commented, "Current"],
    [
      "not by a word in a comment behind it",
      "query($workspaceId:String!){ # query for the sidebar\npublic{model{definitions(workspaceId:$workspaceId){slug}}}}",
      "an anonymous operation",
    ],
    [
      "past a string with a comment sign and a bracket",
      'query Labelled($q:String="#1)",$workspaceId:String!){public{model{definitions(workspaceId:$workspaceId,search:$q){slug}}}}',
      "Labelled",
    ],
    [
      "past a block string with a quote and a comment sign",
      'query Block($q:String="""one " # two""",$workspaceId:String!){a(workspaceId:$workspaceId,q:$q)}',
      "Block",
    ],
    [
      "past an escaped quote and an escaped triple quote",
      'query Escaped($q:String="a \\" # b",$r:String="""a \\""" # b""",$workspaceId:String!){a(workspaceId:$workspaceId,q:$q,r:$r)}',
      "Escaped",
    ],
    [
      "past a variable with a directive",
      "query Directed($limit:Int @range(max:5),$workspaceId:String!){a(workspaceId:$workspaceId,limit:$limit)}",
      "Directed",
    ],
    [
      "when it is a subscription",
      "subscription Watch($workspaceId:String!){a(workspaceId:$workspaceId)}",
      "Watch",
    ],
    [
      "with its digits and underscores",
      named.replace("Posts", "_Posts_2_all"),
      "_Posts_2_all",
    ],
    [
      "behind a fragment",
      "fragment F on M{slug}query Behind($workspaceId:String!){public{model{definitions(workspaceId:$workspaceId){...F}}}}",
      "Behind",
    ],
    [
      "not by one beside it that does not declare the variable",
      "query Plain{a}query Second(\n  $limit:Int\n  $workspaceId:String!\n){b(workspaceId:$workspaceId,limit:$limit)}",
      "Second",
    ],
  ])("is named by its operation, %s", (_case, text, name) => {
    warnWorkspaceIdDeclared(text);
    expect(warnings().map((message) => message.split(" declares ")[0])).toEqual(
      ["cmssy: " + name],
    );
  });

  it("is named once for two texts of one operation", () => {
    warnWorkspaceIdDeclared(named);
    warnWorkspaceIdDeclared(named + " ");
    expect(warnings()).toHaveLength(1);
  });

  it("costs no lookup and no warning once the variable is only in a comment or a string", async () => {
    const sent: { variables: unknown; id: string | null }[] = [];
    const recorded: root.FetchLike = async (url, init) => {
      const id = new Headers(init.headers).get("x-workspace-id");
      sent.push({ variables: JSON.parse(init.body).variables, id });
      return fetch(url, init);
    };
    const clean =
      '# $workspaceId: gone\nquery Clean($limit:Int # $workspaceId: String!\n){a(limit:$limit,q:"$workspaceId")}';
    const cms = createClient({ ...config, fetch: recorded });
    await cms.graphql.query(clean, { limit: 1 });
    await createCmssyClient(config).queryScoped(
      clean,
      { limit: 1 },
      { fetch: recorded, workspaceId: "demo" },
    );
    expect(sent.map(({ variables }) => variables)).toEqual([
      { limit: 1 },
      { limit: 1 },
    ]);
    expect(sent[0]?.id).toBeNull();
    expect(warnings()).toEqual([]);
  });

  it("stays silent for a document that does not declare it and for the SDK's own reads", async () => {
    const plain = "query Plain{public{model{definitions{slug}}}}";
    const cms = createClient({ ...config, fetch });
    await cms.graphql.query(plain);
    await createCmssyClient(config).queryScoped(plain, {}, { fetch });
    await cms.records.list("article");
    await root.fetchCmssyRecords(
      { ...config, draftSecret: "local" },
      "article",
      { fetch },
    );
    expect(warnings()).toEqual([]);
  });
});

describe("outside development", () => {
  it.each(["production", "test", undefined])(
    "says nothing when NODE_ENV is %s",
    async (mode) => {
      vi.stubEnv("NODE_ENV", mode);
      await createClient({ ...config, fetch }).graphql.query(named);
      await createCmssyClient(config).queryScoped(named, {}, { fetch });
      expect(warnings()).toEqual([]);
    },
  );
});

describe("the documents the SDK exports or vendors", () => {
  const exported = [root, internal, commerce, locale, preflight, testing]
    .flatMap((entry) => Object.values(entry))
    .filter((value): value is string => typeof value === "string");
  const vendored = CMSSY_DELIVERY_OPERATIONS.map(({ document }) => document);
  const scoped = [...new Set([...exported, ...vendored])].filter((text) =>
    /\$workspaceId\b/.test(text),
  );
  const names = scoped.map((text) => getOperationAST(parse(text))!.name!.value);

  it("are exactly the operations the warning leaves out", () => {
    expect([...SDK_OPERATIONS].sort()).toEqual([...names].sort());
  });

  it("are the seven a consumer cannot edit", () => {
    expect([...names].sort()).toEqual([
      "BuyerCatalogPrices",
      "BuyerPrices",
      "PublicCatalogPrices",
      "PublicModelDefinitions",
      "PublicModelRecords",
      "PublicPrices",
      "PublicRecordsByIds",
    ]);
  });

  it.each(names.map((name, index) => [name, scoped[index]!] as const))(
    "%s draws no warning",
    (_name, text) => {
      vi.stubEnv("NODE_ENV", "development");
      warnWorkspaceIdDeclared(text);
      expect(warnings()).toEqual([]);
    },
  );

  it("draw one when a caller's operation has another name", () => {
    vi.stubEnv("NODE_ENV", "development");
    warnWorkspaceIdDeclared(scoped[0]!.replace(names[0]!, "Mine"));
    expect(warnings()).toHaveLength(1);
  });
});
