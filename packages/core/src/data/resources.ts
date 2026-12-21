import { createCommerce } from "./commerce";
import type { ScopedVariables, VariablesParameter } from "./client";
import {
  CmssyError,
  createRuntime,
  type ClientOptions,
  type DeliveryRuntime,
  type WorkspaceIdentity,
  type RequestOptions,
} from "./delivery-runtime";
import { documentText, type CmssyOperationInput } from "./document";
import {
  FORM_QUERY,
  FORM_BY_SLUG_QUERY,
  FORM_ID_QUERY,
  type FormSelector,
  SUBMIT_FORM_MUTATION,
  type SubmitFormInput,
} from "./queries";
import { createPages, createLayouts } from "./resource-pages";
import { createRecords, type DefaultModels } from "./resource-records";
import { localesFromSiteConfig } from "./site-locales";

export type ClientContext = Omit<
  ClientOptions,
  "workspaceSlug" | "org" | "apiUrl" | "apiToken" | "devToken"
>;
export type Client<
  Models = DefaultModels,
  PageTypes = DefaultModels,
> = ReturnType<typeof resources<Models, PageTypes>> & {
  with(context: ClientContext): Client<Models, PageTypes>;
};
export function createClient<Models = DefaultModels, PageTypes = DefaultModels>(
  options: ClientOptions,
): Client<Models, PageTypes> {
  return buildClient<Models, PageTypes>(options);
}

function buildClient<Models, PageTypes>(
  options: ClientOptions,
  identity?: WorkspaceIdentity,
): Client<Models, PageTypes> {
  const input = { ...options, headers: { ...options.headers } };
  const runtime = createRuntime(input, identity);
  return {
    ...resources<Models, PageTypes>(runtime),
    with(context: ClientContext): Client<Models, PageTypes> {
      return buildClient<Models, PageTypes>(
        {
          ...input,
          ...context,
          headers: { ...input.headers, ...context.headers },
          org: input.org,
          workspaceSlug: input.workspaceSlug,
          apiUrl: input.apiUrl,
          apiToken: input.apiToken,
          devToken: input.devToken,
        },
        "fetch" in context && context.fetch !== input.fetch
          ? undefined
          : runtime.snapshot(),
      );
    },
  };
}

function resources<Models, PageTypes>(runtime: DeliveryRuntime) {
  function operation(write: boolean) {
    return function <Result = unknown, Variables = Record<string, unknown>>(
      document: CmssyOperationInput<Result, Variables>,
      ...rest: VariablesParameter<ScopedVariables<Variables>, RequestOptions>
    ) {
      const [variables = {}, request] = rest;
      return runtime.request<Result>(
        documentText(document),
        variables as Record<string, unknown>,
        request,
        write,
      );
    };
  }
  return {
    commerce: createCommerce<Models>(runtime),
    pages: createPages<PageTypes>(runtime),
    layouts: createLayouts(runtime),
    records: createRecords<Models>(runtime),
    site: {
      settings: runtime.settings,
      locales: async (options?: RequestOptions) =>
        localesFromSiteConfig(await runtime.settings(options)),
    },
    forms: {
      async get(formId: FormSelector, options?: RequestOptions) {
        if (typeof formId !== "string") {
          const result = await runtime.execute(FORM_BY_SLUG_QUERY, { slug: formId.slug }, options);
          return result.public.form.getBySlug;
        }
        const result = await runtime.execute(FORM_QUERY, { formId }, options);
        return result.public.form.get;
      },
      async submit(
        form: FormSelector,
        data: SubmitFormInput["data"],
        options?: RequestOptions & { website?: string },
      ) {
        const request = runtime.bind({ ...options, cache: "no-store" });
        const formId = typeof form === "string" ? form :
          (await runtime.execute(FORM_ID_QUERY, { slug: form.slug }, request)).public.form.getBySlug?.id;
        if (!formId) throw new CmssyError("NOT_FOUND", "cmssy: form unavailable");
        const result = await runtime.execute(
          SUBMIT_FORM_MUTATION,
          { formId, input: { data, website: options?.website } },
          request,
        );
        return result.public.form.submit;
      },
    },
    graphql: { query: operation(false), mutate: operation(true) },
  };
}
