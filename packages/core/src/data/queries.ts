import { brandingFieldNames } from "@cmssy/types";
import { typedOperation, withoutWorkspaceId } from "./document";
import type {
  CmssyBranding,
  CmssySiteConfig,
  CmssyModelDefinition,
  CmssyModelRecord,
  CmssyRecordList,
  CmssyFormField,
  CmssyFormSettings,
  CmssyFormDefinition,
  CmssyFormSubmitResponse,
  SubmitFormInput,
} from "@cmssy/types";

export type {
  CmssyBranding,
  CmssySiteConfig,
  CmssyModelDefinition,
  CmssyModelRecord,
  CmssyRecordList,
  CmssyFormField,
  CmssyFormSettings,
  CmssyFormDefinition,
  CmssyFormSubmitResponse,
  SubmitFormInput,
};

export interface SiteConfigVariables {
  workspaceSlug: string;
}

export interface SiteConfigResult {
  public: { siteConfig: CmssySiteConfig | null };
}

export const SITE_CONFIG_QUERY = typedOperation<
  SiteConfigResult,
  SiteConfigVariables
>(`query PublicSiteConfig($workspaceSlug: String!) {
  public {
    siteConfig(workspaceSlug: $workspaceSlug) {
      id
      workspaceId
      siteName
      defaultLanguage
      enabledLanguages
      enabledFeatures
      notFoundPageId
      previewUrl
      branding {
        ${brandingFieldNames.join("\n        ")}
      }
    }
  }
}`);

export interface ModelDefinitionsVariables {
  workspaceId: string;
}

export interface ModelDefinitionsResult {
  public: { model: { definitions: CmssyModelDefinition[] } };
}

export const MODEL_DEFINITIONS_QUERY = typedOperation<
  ModelDefinitionsResult,
  ModelDefinitionsVariables
>(`query PublicModelDefinitions($workspaceId: String!) {
  public {
    model {
      definitions(workspaceId: $workspaceId) {
        id name slug description icon color displayField recordCount
      }
    }
  }
}`);

/**
 * How the records list API orders a model's records: `<fieldKey>_asc` or
 * `<fieldKey>_desc`. The API rejects any other value with BAD_USER_INPUT,
 * as it does an unknown field key. Omit it for the model's default sort,
 * else newest first.
 */
export type CmssyRecordSort = `${string}_${"asc" | "desc"}`;

export interface ModelRecordsVariables {
  workspaceId: string;
  modelSlug: string;
  filter?: Record<string, unknown> | null;
  sort?: CmssyRecordSort | null;
  locale?: string | null;
  limit?: number | null;
  offset?: number | null;
  after?: string | null;
  populate?: string[] | null;
  previewSecret?: string | null;
}

export interface ModelRecordsResult {
  public: { model: { records: CmssyRecordList } };
}

export const MODEL_RECORDS_QUERY = typedOperation<
  ModelRecordsResult,
  ModelRecordsVariables
>(`query PublicModelRecords($workspaceId: String!, $modelSlug: String!, $filter: JSON, $sort: String, $locale: String, $limit: Int, $offset: Int, $after: String, $populate: [String!], $previewSecret: String) {
  public {
    model {
      records(workspaceId: $workspaceId, modelSlug: $modelSlug, filter: $filter, sort: $sort, locale: $locale, limit: $limit, offset: $offset, after: $after, populate: $populate, previewSecret: $previewSecret) {
        items { id modelId data status createdAt updatedAt }
        total
        hasMore
        nextCursor
      }
    }
  }
}`);

export const DELIVERY_RECORDS_QUERY = typedOperation<
  ModelRecordsResult,
  Omit<ModelRecordsVariables, "workspaceId">
>(withoutWorkspaceId(MODEL_RECORDS_QUERY));

export interface FormVariables {
  formId: string;
}

export interface FormResult {
  public: { form: { get: CmssyFormDefinition | null } };
}

const FORM_FIELDS = `
        id
        name
        slug
        description
        fields {
          id name fieldType label placeholder helpText
          defaultValue width order showWhen requiredWhen
          options { value label disabled }
          validation { required minLength maxLength minValue maxValue pattern customMessage }
        }
        settings {
          actionType submitButtonLabel successMessage errorMessage
          redirectUrl requireLogin
        }
`;

export const FORM_QUERY = typedOperation<FormResult, FormVariables>(
  `query PublicForm($formId: ID!) {
  public {
    form {
      get(formId: $formId) {
        ${FORM_FIELDS}
      }
    }
  }
}`,
);

export const FORM_BY_SLUG_QUERY = typedOperation<
  { public: { form: { getBySlug: CmssyFormDefinition | null } } },
  { slug: string }
>(`query PublicFormBySlug($slug: String!) {
  public { form { getBySlug(slug: $slug) { ${FORM_FIELDS} } } }
}`);

export const FORM_ID_QUERY = typedOperation<
  { public: { form: { getBySlug: { id: string } | null } } },
  { slug: string }
>(`query PublicFormId($slug: String!) {
  public { form { getBySlug(slug: $slug) { id } } }
}`);

export interface CmssyFormFieldError {
  fieldId: string;
  name: string;
  code: string;
  message: string;
}

export type FormSelector = string | { slug: string };

export interface SubmitFormVariables {
  formId: string;
  input: SubmitFormInput;
}

export interface SubmitFormResult {
  public: { form: { submit: CmssyFormSubmitResponse & { fieldErrors: CmssyFormFieldError[] } } };
}

export const SUBMIT_FORM_MUTATION = typedOperation<
  SubmitFormResult,
  SubmitFormVariables
>(`mutation SubmitForm($formId: ID!, $input: SubmitFormInput!) {
  public {
    form {
      submit(formId: $formId, input: $input) {
        success message submissionId redirectUrl
        fieldErrors { fieldId name code message }
      }
    }
  }
}`);
