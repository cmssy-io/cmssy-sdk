import type { CmssySiteLocales } from "@cmssy/types";
import {
  resolveApiUrl,
  type CmssyClientConfig,
} from "../content/content-client";
import { graphqlRequest, type GraphqlRequestOptions } from "./graphql-request";
import { SITE_CONFIG_QUERY } from "./queries";
import { beginWorkspaceIdLookup, knownWorkspaceId } from "./settings-client";

export type { CmssySiteLocales };

const TTL_MS = 60_000;
const FAILURE_TTL_MS = 5_000;
const MAX_ENTRIES = 64;

interface SiteSettings {
  siteLocales: CmssySiteLocales;
  workspaceId: string | undefined;
}

const cache = new Map<
  string,
  { value: SiteSettings | null; expires: number }
>();

export function localesFromSiteConfig(
  siteConfig: {
    defaultLanguage?: string | null;
    enabledLanguages?: string[];
  } | null,
): CmssySiteLocales {
  const defaultLocale = siteConfig?.defaultLanguage || "en";
  const enabled = siteConfig?.enabledLanguages ?? [];
  return {
    defaultLocale,
    locales: enabled.length > 0 ? enabled : [defaultLocale],
  };
}

async function readSiteSettings(
  config: CmssyClientConfig,
  options?: GraphqlRequestOptions,
): Promise<SiteSettings | null> {
  try {
    const data = await graphqlRequest(
      config,
      SITE_CONFIG_QUERY,
      { workspaceSlug: config.workspaceSlug },
      { ...options, public: true, retry: options?.retry ?? "build" },
      "site config",
    );
    const siteConfig = data.public?.siteConfig ?? null;
    return {
      siteLocales: localesFromSiteConfig(siteConfig),
      workspaceId: siteConfig?.workspaceId || undefined,
    };
  } catch {
    return null;
  }
}

async function loadSiteSettings(
  config: CmssyClientConfig,
  options?: GraphqlRequestOptions,
): Promise<SiteSettings | null> {
  const key = `${resolveApiUrl(config.apiUrl)}::${config.org}::${config.workspaceSlug}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  cache.delete(key);

  const { commit } = beginWorkspaceIdLookup(config);
  const value = await readSiteSettings(config, options);
  const newest = value?.workspaceId ? commit(value.workspaceId) : false;
  const current = cache.get(key)?.value;
  if (current && !newest) return current;
  if (value?.workspaceId && !newest)
    return {
      ...value,
      workspaceId: knownWorkspaceId(config) ?? value.workspaceId,
    };

  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(key, {
    value,
    expires: Date.now() + (value ? TTL_MS : FAILURE_TTL_MS),
  });
  return value;
}

export async function resolveSiteSettings(
  config: CmssyClientConfig,
  options?: GraphqlRequestOptions,
): Promise<SiteSettings> {
  return (
    (await loadSiteSettings(config, options)) ?? {
      siteLocales: { defaultLocale: "en", locales: ["en"] },
      workspaceId: knownWorkspaceId(config),
    }
  );
}

export async function resolveSiteLocales(
  config: CmssyClientConfig,
  options?: GraphqlRequestOptions,
): Promise<CmssySiteLocales> {
  return (await resolveSiteSettings(config, options)).siteLocales;
}

export async function resolveCmssyLocale(
  config: CmssyClientConfig,
  path: string[] | undefined,
  options?: GraphqlRequestOptions,
): Promise<string | undefined> {
  const settings = await loadSiteSettings(config, options);
  if (!settings) return undefined;
  return splitLocaleFromPath(path, settings.siteLocales).locale;
}

export function splitLocaleFromPath(
  path: string[] | undefined,
  siteLocales: CmssySiteLocales,
): { locale: string; path: string[] | undefined } {
  const first = path?.[0];
  if (
    first &&
    first !== siteLocales.defaultLocale &&
    siteLocales.locales.includes(first)
  ) {
    return { locale: first, path: path!.slice(1) };
  }
  return { locale: siteLocales.defaultLocale, path };
}
