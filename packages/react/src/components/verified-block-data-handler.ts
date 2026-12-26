import type { CmssyClientConfig, CmssyFormDefinition } from "@cmssy/core";
import {
  CMSSY_EDIT_TOKEN_HEADER,
  CMSSY_EDIT_URL_TOKEN_PAGE,
  CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX,
  verifyCmssyEditToken,
} from "@cmssy/core";
import type { BlockDefinition } from "../registry";
import {
  handleBlockDataRequest,
  type CmssyBlockDataRequest,
  type ResolveBlockDataRequestOptions,
} from "./block-data-request";

export interface CmssyBlockDataHandlerOptions {
  forms?: Record<string, CmssyFormDefinition>;
  appContext?: Record<string, unknown>;
  /** @deprecated The delivery route names the workspace, so leave it out. Removed in v21. */
  workspaceId?: string;
}

function pageOf(body: unknown): string {
  if (typeof body !== "object" || body === null) return "";
  const page = (body as { page?: unknown }).page;
  if (typeof page !== "object" || page === null) return "";
  const slug = (page as { slug?: unknown }).slug;
  return typeof slug === "string" ? slug : "";
}

export function createBlockDataHandler(
  config: CmssyClientConfig & { draftSecret?: string },
  blocks: BlockDefinition[],
  options: CmssyBlockDataHandlerOptions = {},
) {
  return verifiedBlockDataHandler(config, { blocks, config, ...options });
}

export function verifiedBlockDataHandler(
  config: { draftSecret?: string },
  options:
    | ResolveBlockDataRequestOptions
    | ((
        body: CmssyBlockDataRequest,
        signal: AbortSignal,
      ) => Promise<ResolveBlockDataRequestOptions>),
) {
  return async function handle(request: Request): Promise<Response> {
    if (!config.draftSecret) {
      return new Response(
        "cmssy: the block data route needs config.draftSecret to verify the editor",
        { status: 500 },
      );
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { message: "cmssy: body is not JSON" },
        { status: 400 },
      );
    }
    const page = pageOf(body);
    const authorized =
      page !== CMSSY_EDIT_URL_TOKEN_PAGE &&
      !page.startsWith(CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX) &&
      (await verifyCmssyEditToken(
        request.headers.get(CMSSY_EDIT_TOKEN_HEADER),
        config.draftSecret,
        { page },
      ));
    if (!authorized) {
      return new Response(
        "cmssy: block data needs the edit token the editor page was rendered with",
        { status: 403 },
      );
    }
    return handleBlockDataRequest(
      body,
      typeof options === "function"
        ? (parsed) => options(parsed, request.signal)
        : options,
    );
  };
}
