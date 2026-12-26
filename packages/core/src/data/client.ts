import {
  resolveApiUrl,
  type CmssyClientConfig,
} from "../content/content-client";
import {
  declaresWorkspaceId,
  documentText,
  type CmssyOperationInput,
} from "./document";
import { graphqlRequest, type GraphqlRequestOptions } from "./graphql-request";
import { cachedWorkspaceId } from "./settings-client";
import { warnWorkspaceIdDeclared } from "./workspace-id-warning";

export interface QueryScopedOptions extends Omit<
  GraphqlRequestOptions,
  "public"
> {
  /** @deprecated The delivery route names the workspace, so leave it out. Removed in v21. */
  workspaceId?: string;
}

type WorkspaceScoped<Variables> = "workspaceId" extends keyof Variables
  ? Omit<Variables, "workspaceId"> & { workspaceId?: string | null }
  : Variables;

export type ScopedVariables<Variables> = "channel" extends keyof Variables
  ? Omit<WorkspaceScoped<Variables>, "channel"> & {
      channel?: string | null;
    }
  : WorkspaceScoped<Variables>;

export type VariablesParameter<Variables, Options> =
  Record<string, never> extends Variables
    ? [variables?: Variables, options?: Options]
    : [variables: Variables, options?: Options];

export interface CmssyClient {
  readonly config: CmssyClientConfig;
  query<Result = unknown, Variables = Record<string, unknown>>(
    document: CmssyOperationInput<Result, Variables>,
    ...rest: VariablesParameter<Variables, GraphqlRequestOptions>
  ): Promise<Result>;
  queryScoped<Result = unknown, Variables = Record<string, unknown>>(
    document: CmssyOperationInput<Result, Variables>,
    ...rest: VariablesParameter<ScopedVariables<Variables>, QueryScopedOptions>
  ): Promise<Result>;
  /** @deprecated The delivery route names the workspace, so no request needs the id. `cms.site.settings()` returns it. Removed in v21. */
  resolveWorkspaceId(options?: GraphqlRequestOptions): Promise<string>;
}

export function createCmssyClient(input: CmssyClientConfig): CmssyClient {
  const config: CmssyClientConfig = {
    ...input,
    apiUrl: resolveApiUrl(input.apiUrl),
  };
  function resolveWorkspaceId(
    options?: GraphqlRequestOptions,
  ): Promise<string> {
    return cachedWorkspaceId(config, options);
  }

  function query<T>(
    document: string,
    variables: Record<string, unknown>,
    options?: GraphqlRequestOptions,
  ): Promise<T> {
    return graphqlRequest<T>(
      config,
      document,
      variables,
      options,
      "graphql operation",
    );
  }

  async function queryScoped<T>(
    document: string,
    variables: Record<string, unknown>,
    options: QueryScopedOptions = {},
  ): Promise<T> {
    const declared = declaresWorkspaceId(document);
    if (declared) warnWorkspaceIdDeclared(document);
    const { workspaceId: provided, headers, ...rest } = options;
    const unfilled =
      declared &&
      (variables.workspaceId === undefined || variables.workspaceId === null);
    const workspaceId =
      provided ??
      (unfilled ? await resolveWorkspaceId({ ...rest, headers }) : undefined);
    const scopedVariables = unfilled
      ? { ...variables, workspaceId }
      : variables;
    return graphqlRequest<T>(
      config,
      document,
      scopedVariables,
      {
        ...rest,
        public: true,
        headers:
          workspaceId === undefined
            ? headers
            : { ...headers, "x-workspace-id": workspaceId },
      },
      "graphql operation",
    );
  }

  const client: CmssyClient = {
    config,
    resolveWorkspaceId,
    query: ((
      document: unknown,
      variables: Record<string, unknown> = {},
      options?: GraphqlRequestOptions,
    ) =>
      query(
        documentText(document),
        variables,
        options,
      )) as CmssyClient["query"],
    queryScoped: ((
      document: unknown,
      variables: Record<string, unknown> = {},
      options: QueryScopedOptions = {},
    ) =>
      queryScoped(
        documentText(document),
        variables,
        options,
      )) as CmssyClient["queryScoped"],
  };

  return client;
}
