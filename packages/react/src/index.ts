/** @deprecated Import graphqlRequest from @cmssy/core. */
export { graphqlRequest } from "@cmssy/core";
export {
  evaluateFieldConditionGroup,
  isFormFieldRequired,
  isFormFieldVisible,
  visibleFormFields,
} from "@cmssy/core";
export type { ConditionalFormField } from "@cmssy/core";
export type { GraphqlRequestOptions } from "@cmssy/core";
export { CmssyRequestError } from "@cmssy/core";
export type { RetryPolicy, RetryOption, CmssyRetryMode } from "@cmssy/core";
export {
  /** @deprecated Import from @cmssy/core. */
  createCmssyClient,
  defineCmssyLayout,
  /** @deprecated Import from @cmssy/core. */
  typedOperation,
} from "@cmssy/core";
export type {
  CmssyLayout,
  CmssyRegion,
  CmssyRegionOf,
  CmssyRegionSettings,
  CmssyRegionSettingsOf,
  LayoutRegionId,
  LayoutRegion,
} from "@cmssy/core";
export type {
  CmssyClient,
  CmssyOperation,
  CmssyOperationInput,
  CmssyTypedDocument,
  QueryScopedOptions,
  ScopedVariables,
  VariablesParameter,
} from "@cmssy/core";
export type {
  CmssyClientConfig,
  FetchPageOptions,
  FetchLike,
  FetchLikeResponse,
  RawBlock,
  CmssyPageData,
  CmssyPageSummary,
  CmssyPageMeta,
  CmssyLocalizedValue,
  RawLayoutBlock,
  CmssyLayoutGroup,
} from "@cmssy/core";
export type {
  CmssySiteConfig,
  CmssyBranding,
  CmssyModelDefinition,
  CmssyModelRecord,
  CmssyRecordList,
  CmssyRecordSort,
  CmssyFormDefinition,
  CmssyFormField,
  CmssyFormSettings,
  CmssyFormSubmitResponse,
  SubmitFormInput,
} from "@cmssy/core";

export { fields } from "@cmssy/core";
export {
  mediaAlt,
  mediaDuration,
  mediaType,
  mediaUrl,
  mediaUrls,
} from "@cmssy/core";
export type { MediaLike } from "@cmssy/core";
export { FieldType, MediaType, mediaTypeValues } from "@cmssy/core";
export type {
  BlockPropsSchema,
  FieldControl,
  InferBlockContent,
  TypedField,
} from "@cmssy/core";
export { defineBlock, buildBlockMap } from "./registry";
export type { BlockDefinition, BlockMap, BlockProps } from "./registry";
export type {
  FieldCondition,
  FieldConditionGroup,
  FieldConditionLogic,
} from "@cmssy/types";
export { buildBlockContext } from "@cmssy/core/internal";
export type {
  CmssyBlockContext,
  CmssyLocaleContext,
  CmssyBlockMember,
  CmssyBlockAuthContext,
  CmssyBlockWorkspace,
  CmssyBlockPage,
  BuildBlockContextExtra,
} from "@cmssy/core";

export { CmssyServerPage } from "./components/cmssy-server-page";
export type { CmssyServerPageProps } from "./components/cmssy-server-page";
export type {
  EditorBlockData,
  LayoutBlockPage,
  ResolveBlockDataOptions,
  ResolveLayoutBlockDataOptions,
} from "./components/resolve-block-data";
export {
  resolveEditorBlockData,
  resolveEditorLayoutBlockData,
} from "./components/resolve-block-data";
export { resolveCmssyLayoutSlot } from "./components/resolve-layout-slot";
export type {
  ResolveCmssyLayoutSlotOptions,
  CmssyLayoutSlotResolution,
  CmssyLayoutSlotLocaleSource,
  CmssyLayoutUnavailable,
} from "./components/resolve-layout-slot";
export { resolveCmssyLayout } from "./components/resolve-layout";
export type {
  CmssyLayoutEditableProps,
  CmssyLayoutResolution,
  ResolveCmssyLayoutOptions,
} from "./components/resolve-layout";
export { CmssyServerLayout } from "./components/cmssy-server-layout";
export type { CmssyServerLayoutProps } from "./components/cmssy-server-layout";
export { CmssyBlocks } from "./components/cmssy-blocks";
export type { CmssyBlocksProps } from "./components/cmssy-blocks";
export { CmssyLayoutRegion } from "./components/cmssy-layout-region";
export type { CmssyLayoutRegionProps } from "./components/cmssy-layout-region";
export {
  loadCmssyRoute,
  defineCmssyRouteConfig,
} from "./components/load-cmssy-route";
export type {
  CmssyRouteConfig,
  CmssyRouteData,
  LoadCmssyRouteOptions,
} from "./components/load-cmssy-route";
export { createSite } from "./components/site";
export type { Site, SiteOptions, SiteRequest } from "./components/site";
export type { SiteRoute, SitePage } from "./components/site-route";
export type { SitePageData } from "./components/site-request";
export { CmssyBlock } from "./components/cmssy-block";
export type { CmssyBlockProps } from "./components/cmssy-block";
export { UnknownBlock } from "./components/unknown-block";
export type { UnknownBlockProps } from "./components/unknown-block";

export { PROTOCOL_VERSION, isProtocolCompatible } from "@cmssy/core";
export { postToEditor, parseEditorMessage, normalizeOrigin } from "@cmssy/core";
export type { PostTarget } from "@cmssy/core";
export type {
  FieldDefinition,
  BlockSchema,
  BlockMeta,
  BlockRect,
  ReadyMessage,
  BoundsMessage,
  ClickMessage,
  AppToEditorMessage,
  SelectMessage,
  PatchMessage,
  ParentReadyMessage,
  EditorToAppMessage,
} from "@cmssy/core";

export {
  handleBlockDataRequest,
  parseBlockDataRequest,
  resolveBlockDataRequest,
} from "./components/block-data-request";
export type {
  CmssyBlockDataRequest,
  CmssyBlockDataRequestBlock,
  CmssyBlockDataRequestPage,
  CmssyBlockDataResult,
  ResolveBlockDataRequestOptions,
} from "./components/block-data-request";

export { createBlockDataHandler } from "./components/verified-block-data-handler";
export type { CmssyBlockDataHandlerOptions } from "./components/verified-block-data-handler";
