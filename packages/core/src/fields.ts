import type {
  BlockPropsSchema,
  CmssyModelRecord,
  FieldControl,
  FieldOptions,
  FieldType,
  FieldTypeValueMap,
  FieldDefinition,
  FieldValidation,
  InferBlockContent,
  PageRef,
  ResolvedMediaValue,
  RelationMode,
  TypedField,
} from "@cmssy/types";
import type { CmssyRecordSort } from "./data/queries";
import type { RegisteredData, RegisteredModel } from "./register";

export type {
  BlockPropsSchema,
  FieldControl,
  FieldOptions,
  InferBlockContent,
  TypedField,
};

/**
 * Whether the content is guaranteed to carry the field. Only `required` says
 * so: a declared `defaultValue` seeds the editor and is not put in place at
 * read time, so it promises nothing about the stored content (CMS-1220).
 */
type Declared<O> = O extends { required: true } ? true : false;

type BaseFieldOptions = Pick<
  FieldOptions,
  | "label"
  | "defaultValue"
  | "helperText"
  | "required"
  | "placeholder"
  | "tab"
  | "localized"
  | "showWhen"
> & { validation?: FieldValidation };

type ItemCountOptions = Pick<FieldOptions, "minItems" | "maxItems">;

type ChoiceFieldOptions = BaseFieldOptions & Pick<FieldOptions, "options">;

type MultiselectFieldOptions = ChoiceFieldOptions & ItemCountOptions;

type MediaFieldOptions = BaseFieldOptions &
  Pick<
    FieldOptions,
    | "multiple"
    | "acceptedTypes"
    | "accept"
    | "maxSize"
    | "aspectRatio"
    | "aspectRatios"
  >;

type PageSelectorFieldOptions = BaseFieldOptions &
  Pick<FieldOptions, "multiple" | "pageType">;

type RepeaterFieldOptions = BaseFieldOptions &
  Pick<
    FieldOptions,
    | "itemSchema"
    | "minItems"
    | "maxItems"
    | "itemLabel"
    | "addButtonLabel"
    | "collapsible"
  >;

type ObjectFieldOptions = BaseFieldOptions &
  Required<Pick<FieldOptions, "itemSchema">>;

type TableFieldOptions = BaseFieldOptions & Pick<FieldOptions, "maxColumns">;

type RelationFieldOptions = BaseFieldOptions &
  ItemCountOptions & {
    model: RegisteredModel;
    mode?: RelationMode;
    multiple?: boolean;
    /** `<fieldKey>_asc` / `<fieldKey>_desc`; omit for the model's default sort. */
    sort?: CmssyRecordSort;
    limit?: number;
  };

type Only<O, Shape, Field extends string> = Shape & {
  [
    Key in Exclude<keyof O, keyof Shape>
  ]: `fields.${Field} has no option: ${Key & string}`;
};

type MediaOnly<O> = Only<O, MediaFieldOptions & ItemCountOptions, "media"> & {
  [Key in Extract<keyof O, keyof ItemCountOptions>]: O extends {
    multiple: true;
  }
    ? number
    : `fields.media counts items only with multiple: true`;
};

type OptionValue<O> = O extends {
  options: readonly (infer Option extends string)[];
}
  ? Option
  : string;

type MediaValue<O> = ResolvedMediaValue<
  O extends { multiple: true } ? true : false
>;

type RepeaterValue<O> = O extends {
  itemSchema: infer Schema extends BlockPropsSchema;
}
  ? InferBlockContent<Schema>[]
  : Record<string, unknown>[];

type ObjectValue<O> = O extends {
  itemSchema: infer Schema extends BlockPropsSchema;
}
  ? InferBlockContent<Schema>
  : Record<string, unknown>;

type RelationRecord<O extends RelationFieldOptions> = CmssyModelRecord<
  RegisteredData<O["model"]>
>;

type RelationValue<O extends RelationFieldOptions> = O extends { mode: "all" } | { multiple: true }
  ? RelationRecord<O>[]
  : RelationRecord<O> | undefined;

/**
 * A page selector holds a list unless it is explicitly single. The default is
 * the multiple one, which is the reading the editor already takes: it treats
 * only `multiple: false` as single.
 */
type PageSelectorValue<O> = O extends { multiple: false }
  ? PageRef | undefined
  : PageRef[];

function build(type: FieldType, opts: FieldOptions): FieldDefinition {
  return { type, label: opts.label ?? "", ...opts } as FieldDefinition;
}

function control<T extends FieldType>(type: T) {
  return <const O extends Only<O, BaseFieldOptions, T>>(opts: O = {} as O) =>
    build(type, opts) as TypedField<FieldTypeValueMap[T], Declared<O>>;
}

function choice<T extends "select" | "radio">(type: T) {
  return <const O extends Only<O, ChoiceFieldOptions, T>>(opts: O) =>
    build(type, opts) as TypedField<OptionValue<O>, Declared<O>>;
}

export const fields = {
  text: control("text"),
  textarea: control("textarea"),
  richText: control("richText"),
  markdown: control("markdown"),
  number: control("number"),
  date: control("date"),
  datetime: control("datetime"),
  boolean: control("boolean"),
  color: control("color"),
  link: control("link"),
  url: control("url"),
  email: control("email"),
  json: control("json"),
  form: control("form"),

  table: <const O extends Only<O, TableFieldOptions, "table">>(
    opts: O = {} as O,
  ) =>
    build("table", opts) as TypedField<FieldTypeValueMap["table"], Declared<O>>,

  select: choice("select"),
  radio: choice("radio"),

  multiselect: <
    const O extends Only<O, MultiselectFieldOptions, "multiselect">,
  >(
    opts: O,
  ) => build("multiselect", opts) as TypedField<OptionValue<O>[], Declared<O>>,

  media: <const O extends MediaOnly<O>>(opts: O = {} as O) =>
    build("media", opts) as TypedField<MediaValue<O>, Declared<O>>,

  pageSelector: <
    const O extends Only<O, PageSelectorFieldOptions, "pageSelector">,
  >(
    opts: O = {} as O,
  ) =>
    build("pageSelector", opts) as TypedField<
      PageSelectorValue<O>,
      Declared<O>
    >,

  repeater: <const O extends Only<O, RepeaterFieldOptions, "repeater">>(
    opts: O,
  ) => build("repeater", opts) as TypedField<RepeaterValue<O>, Declared<O>>,

  object: <const O extends Only<O, ObjectFieldOptions, "object">>(opts: O) =>
    build("object", opts) as TypedField<ObjectValue<O>, Declared<O>>,

  relation: <const O extends Only<O, RelationFieldOptions, "relation">>(
    opts: O,
  ) => {
    const { model, mode, ...rest } = opts;
    return build("relation", {
      ...rest,
      relationTo: `model:${model}`,
      relationType: mode === "all" || opts.multiple ? "hasMany" : "hasOne",
      relationMode: mode ?? "picked",
    }) as TypedField<RelationValue<O>, Declared<O>>;
  },
};
