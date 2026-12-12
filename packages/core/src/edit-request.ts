import { verifyCmssyEditToken } from "./edit-token";
import { cmssySecretsMatch } from "./secret-match";

export const CMSSY_EDIT_HEADER = "x-cmssy-edit";
export const CMSSY_EDIT_QUERY_PARAM = "cmssyEdit";
export const CMSSY_SECRET_QUERY_PARAM = "cmssySecret";
export const CMSSY_PREVIEW_QUERY_PARAM = "cmssyPreview";
export const CMSSY_EDIT_URL_TOKEN_PAGE = "cmssy:edit-url";
export const CMSSY_EDIT_TOKEN_CAPABILITY = "edit-token";
export const CMSSY_DRAFT_TOKEN_CAPABILITY = "draft-token";
const MAX_EDIT_URL_TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;

interface EditSearchParams {
  getAll: (name: string) => string[];
  get: (name: string) => string | null;
}

export async function cmssyEditCredentialMatches(
  provided: string,
  draftSecret: string,
): Promise<boolean> {
  if (!provided || !draftSecret) return false;
  if (await cmssySecretsMatch(provided, draftSecret)) return true;
  const expiresAt = Number(provided.slice(0, provided.indexOf(".")));
  if (expiresAt - Date.now() > MAX_EDIT_URL_TOKEN_LIFETIME_MS) return false;
  return verifyCmssyEditToken(provided, draftSecret, {
    page: CMSSY_EDIT_URL_TOKEN_PAGE,
  });
}

export async function isVerifiedEditUrl(
  url: { searchParams: EditSearchParams },
  config: { draftSecret: string },
): Promise<boolean> {
  if (!url.searchParams.getAll(CMSSY_EDIT_QUERY_PARAM).includes("1")) {
    return false;
  }
  const provided = url.searchParams.get(CMSSY_SECRET_QUERY_PARAM);
  if (!provided || !config.draftSecret) return false;
  return cmssyEditCredentialMatches(provided, config.draftSecret);
}

export async function isVerifiedPreviewUrl(
  url: { searchParams: EditSearchParams },
  config: { draftSecret: string },
): Promise<boolean> {
  if (!url.searchParams.getAll(CMSSY_PREVIEW_QUERY_PARAM).includes("1")) {
    return false;
  }
  const provided = url.searchParams.get(CMSSY_SECRET_QUERY_PARAM);
  if (!provided || !config.draftSecret) return false;
  return cmssyEditCredentialMatches(provided, config.draftSecret);
}
