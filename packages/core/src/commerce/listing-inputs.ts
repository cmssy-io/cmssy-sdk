// The two listing arguments GraphQL carries as JSON. The server refuses a key
// it does not know, so these types are the whole contract.

export interface CmssyListingCategory {
  id: string;
  name: string;
  parentId: string | null;
  schemaVersion: string | null;
}

/** One page of the category tree. At most 200 pages for a snapshot. */
export interface CmssyListingCategoryPage {
  /** The same for every page of one report. */
  snapshotId: string;
  /** The `generation` this report builds on, 0 for the first. */
  baseGeneration: number;
  /** `FULL` replaces the tree, `DELTA` changes it. */
  mode: "FULL" | "DELTA";
  /** Zero based. */
  page: number;
  last: boolean;
  items: CmssyListingCategory[];
  removedIds: string[];
}

export interface CmssyListingRequirementField {
  /** Letters, digits, `_` and `-`, at most 64. */
  id: string;
  label: string;
  type: "TEXT" | "INTEGER" | "DECIMAL" | "BOOLEAN" | "ENUM" | "MULTI_ENUM";
  unit?: string;
  required: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  options?: { id: string; label: string }[];
  requiredWhen?: { field: string; operator: "EQ" | "NEQ" | "IN"; values: string[] };
}

/** The fields a category asks for. */
export interface CmssyListingRequirementsSchema {
  fields: CmssyListingRequirementField[];
}
