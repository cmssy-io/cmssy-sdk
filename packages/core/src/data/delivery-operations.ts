import { PUBLIC_PAGE_SUMMARIES_QUERY } from "./page-summaries";
import {
  PUBLIC_PAGES_QUERY,
  PUBLIC_PAGE_BY_ID_QUERY,
  PUBLIC_PAGE_LAYOUTS_QUERY,
  PUBLIC_PAGE_LAYOUTS_BY_KEY_QUERY,
  PUBLIC_PAGE_LAYOUT_KEY_QUERY,
  PUBLIC_PAGE_META_QUERY,
  PUBLIC_PAGE_QUERY,
} from "../content/content-client";
import { RECORDS_BY_IDS_QUERY } from "./block-content";
import { BUYER_PRICES_QUERY } from "./buyer-prices";
import {
  FORM_QUERY,
  MODEL_RECORDS_QUERY,
  SITE_CONFIG_QUERY,
  SUBMIT_FORM_MUTATION,
} from "./queries";

export interface CmssyDeliveryOperation {
  purpose: string;
  document: string;
}

export const CMSSY_DELIVERY_OPERATIONS: readonly CmssyDeliveryOperation[] = [
  {
    purpose: "Languages, branding and the 404 page - the workspace's settings.",
    document: SITE_CONFIG_QUERY,
  },
  {
    purpose: "One page with its blocks. `previewSecret` returns the draft.",
    document: PUBLIC_PAGE_QUERY,
  },
  {
    purpose: "One page by id - what the workspace's 404 page setting stores.",
    document: PUBLIC_PAGE_BY_ID_QUERY,
  },
  {
    purpose: "Published page summaries - follow nextCursor for sitemaps and static paths.",
    document: PUBLIC_PAGE_SUMMARIES_QUERY,
  },
  {
    purpose: "Legacy all-pages array for existing generated clients.",
    document: PUBLIC_PAGES_QUERY,
  },
  {
    purpose: "SEO fields for one page, without fetching its blocks.",
    document: PUBLIC_PAGE_META_QUERY,
  },
  {
    purpose: "Header, footer and the other layout regions for a page.",
    document: PUBLIC_PAGE_LAYOUTS_QUERY,
  },
  {
    purpose:
      "The layout key of a page - pages that inherit one layout share it.",
    document: PUBLIC_PAGE_LAYOUT_KEY_QUERY,
  },
  {
    purpose:
      "Layout regions by that key - one cached read for every page sharing it.",
    document: PUBLIC_PAGE_LAYOUTS_BY_KEY_QUERY,
  },
  {
    purpose: "Records of one model - the typed half of `cmssy types`.",
    document: MODEL_RECORDS_QUERY,
  },
  {
    purpose: "Records by id - how a relation field resolves to records.",
    document: RECORDS_BY_IDS_QUERY,
  },
  {
    purpose: "A form definition, for rendering and validating it.",
    document: FORM_QUERY,
  },
  {
    purpose:
      "Submitting that form - rendering one without this is half a feature.",
    document: SUBMIT_FORM_MUTATION,
  },
  {
    purpose:
      "The signed-in member's prices, read once after the anonymous catalogue rendered.",
    document: BUYER_PRICES_QUERY,
  },
];
