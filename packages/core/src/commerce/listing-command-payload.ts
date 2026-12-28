// What claimCommand hands over is untyped JSON. Its shape depends on the
// operation and the contract version of the command, so each pair has one exact
// decoder. Anything else is refused whole: a connector must never act on a
// payload it only half understands.

export interface CmssyListingOffer {
  namespace: string;
  externalOfferId: string;
}

export interface CmssyListingCommandPrice {
  /** Gross price of one unit in minor units. */
  amountMinor: number;
  currency: string;
  /** The price state the operator approved. */
  priceRevision: string;
  taxRate: number | null;
  /** What the marketplace showed last, before this write. */
  observed: { amountMinor: number; currency: string } | null;
}

export interface CmssyListingCommandStock {
  /** The absolute quantity to set. */
  quantity: number;
  stockRevision: string;
  epoch: number;
  /** Write only while the channel still shows this quantity at `sourceVersion`. */
  expectedQuantity: number;
  sourceVersion: string;
}

export interface CmssyListingFieldValue {
  fieldId: string;
  type: "TEXT" | "INTEGER" | "DECIMAL" | "BOOLEAN" | "ENUM" | "MULTI_ENUM";
  values: string[];
  unit: string | null;
  source: "INHERIT" | "SET";
}

export interface CmssyListingCommandContent {
  contractVersion: 1;
  contentRevision: string;
  locale: string;
  title: string;
  description: string | null;
  media: string[];
  attributes: { key: string; value: string }[];
}

export interface CmssyListingCommandFields {
  categoryId: string;
  schemaDigest: string;
  schemaVersion: string;
  values: CmssyListingFieldValue[];
  /** Fields to empty on the marketplace. */
  clearFields: string[];
  content: CmssyListingCommandContent;
}

export type CmssyListingCommandPayloadRefusal =
  | "UNSUPPORTED_OPERATION"
  | "UNSUPPORTED_VERSION"
  | "INVALID_PAYLOAD";

/**
 * The payload of a claimed command. Act only when `usable` is true. Otherwise
 * report the command as `REJECTED` with `UNSUPPORTED`: its lease is still yours.
 */
export type CmssyListingCommandPayload =
  | { usable: true; operation: "PUBLISH"; contractVersion: 1; fields: CmssyListingCommandFields }
  | {
      usable: true;
      operation: "PUBLISH";
      contractVersion: 2;
      fields: CmssyListingCommandFields;
      price: CmssyListingCommandPrice;
    }
  | {
      usable: true;
      operation: "UPDATE_CONTENT";
      contractVersion: 1;
      offer: CmssyListingOffer;
      fields: CmssyListingCommandFields;
    }
  | {
      usable: true;
      operation: "UPDATE_PRICE";
      contractVersion: 2;
      offer: CmssyListingOffer;
      price: CmssyListingCommandPrice;
    }
  | {
      usable: true;
      operation: "PAUSE" | "RESUME" | "END";
      contractVersion: 1;
      offer: CmssyListingOffer;
    }
  | {
      usable: true;
      operation: "UPDATE_STOCK";
      contractVersion: 3;
      offer: CmssyListingOffer;
      stock: CmssyListingCommandStock;
    }
  | { usable: false; reason: CmssyListingCommandPayloadRefusal };

// Undefined means invalid. JSON has no undefined, so it never is a value.
type Decoder<T> = (value: unknown) => T | undefined;
type Shape<T> = { [K in keyof T]-?: Decoder<T[K]> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Exactly these keys: an extra one is a contract this SDK does not know.
function shape<T>(fields: Shape<T>): Decoder<T> {
  const keys = Object.keys(fields) as (keyof T & string)[];
  return (value) => {
    if (!isRecord(value) || Object.keys(value).length !== keys.length) return undefined;
    const decoded: Partial<T> = {};
    for (const key of keys) {
      if (!Object.hasOwn(value, key)) return undefined;
      const field = fields[key](value[key]);
      if (field === undefined) return undefined;
      decoded[key] = field;
    }
    return decoded as T;
  };
}

function list<T>(item: Decoder<T>): Decoder<T[]> {
  return (value) => {
    if (!Array.isArray(value)) return undefined;
    const decoded: T[] = [];
    for (const entry of value) {
      const one = item(entry);
      if (one === undefined) return undefined;
      decoded.push(one);
    }
    return decoded;
  };
}

function nullable<T>(inner: Decoder<T>): Decoder<T | null> {
  return (value) => (value === null ? null : inner(value));
}

function oneOf<const T extends string>(...allowed: T[]): Decoder<T> {
  return (value) => allowed.find((entry) => entry === value);
}

function matching(pattern: RegExp): Decoder<string> {
  return (value) => (typeof value === "string" && pattern.test(value) ? value : undefined);
}

const string: Decoder<string> = (value) => (typeof value === "string" ? value : undefined);
const text: Decoder<string> = (value) =>
  typeof value === "string" && value.length > 0 ? value : undefined;
const count: Decoder<number> = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const amount: Decoder<number> = (value) => {
  const whole = count(value);
  return whole === undefined || whole === 0 ? undefined : whole;
};
const rate: Decoder<number> = (value) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
const currency = matching(/^[A-Z]{3}$/);
const digest = matching(/^[0-9a-f]{64}$/);
const version1: Decoder<1> = (value) => (value === 1 ? 1 : undefined);

// An external ID is opaque and case-sensitive: one with surrounding whitespace
// would name another offer on the marketplace.
function externalKey(max: number): Decoder<string> {
  return (value) =>
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value === value.trim() &&
    !/\p{Cc}|\p{Surrogate}/u.test(value)
      ? value
      : undefined;
}

const OFFER = { namespace: externalKey(64), externalOfferId: externalKey(256) };

const price = shape<CmssyListingCommandPrice>({
  amountMinor: amount,
  currency,
  priceRevision: digest,
  taxRate: nullable(rate),
  observed: nullable(shape({ amountMinor: amount, currency })),
});

const quantity: Decoder<number> = (value) => {
  const n = count(value);
  return n !== undefined && n <= 2147483647 ? n : undefined;
};

const stock = shape<CmssyListingCommandStock>({
  quantity,
  stockRevision: digest,
  epoch: count,
  expectedQuantity: quantity,
  sourceVersion: matching(/^[!-~]{1,160}$/),
});

const values = list(
  shape<CmssyListingFieldValue>({
    fieldId: text,
    type: oneOf("TEXT", "INTEGER", "DECIMAL", "BOOLEAN", "ENUM", "MULTI_ENUM"),
    values: (value) => {
      const entries = list(string)(value);
      return entries?.length ? entries : undefined;
    },
    unit: nullable(text),
    source: oneOf("INHERIT", "SET"),
  }),
);

const FIELDS: Shape<CmssyListingCommandFields> = {
  categoryId: text,
  schemaDigest: text,
  schemaVersion: text,
  values,
  clearFields: list(text),
  content: shape<CmssyListingCommandContent>({
    contractVersion: version1,
    contentRevision: text,
    locale: text,
    title: matching(/\S/),
    description: nullable(string),
    media: list(text),
    attributes: list(shape({ key: string, value: string })),
  }),
};

const publication = shape<CmssyListingCommandFields>(FIELDS);
const pricedPublication = shape({ ...FIELDS, price });
const contentUpdate = shape({ ...FIELDS, ...OFFER });
const priceUpdate = shape({ ...OFFER, price });
const stockUpdate = shape({ ...OFFER, stock });
const offerOnly = shape<CmssyListingOffer>(OFFER);

type Usable = Extract<CmssyListingCommandPayload, { usable: true }>;

// Operation -> contract version -> decoder. A pair missing here was never sent
// by a server this SDK was built against.
const CONTRACTS: Record<string, Record<number, (payload: unknown) => Usable | undefined>> = {
  PUBLISH: {
    1: (payload) => {
      const fields = publication(payload);
      return fields && { usable: true, operation: "PUBLISH", contractVersion: 1, fields };
    },
    2: (payload) => {
      const decoded = pricedPublication(payload);
      if (!decoded) return undefined;
      const { price: approved, ...fields } = decoded;
      return { usable: true, operation: "PUBLISH", contractVersion: 2, fields, price: approved };
    },
  },
  UPDATE_CONTENT: {
    1: (payload) => {
      const decoded = contentUpdate(payload);
      if (!decoded) return undefined;
      const { namespace, externalOfferId, ...fields } = decoded;
      return {
        usable: true,
        operation: "UPDATE_CONTENT",
        contractVersion: 1,
        offer: { namespace, externalOfferId },
        fields,
      };
    },
  },
  UPDATE_PRICE: {
    2: (payload) => {
      const decoded = priceUpdate(payload);
      if (!decoded) return undefined;
      const { price: approved, ...offer } = decoded;
      return { usable: true, operation: "UPDATE_PRICE", contractVersion: 2, offer, price: approved };
    },
  },
  UPDATE_STOCK: {
    3: (payload) => {
      const decoded = stockUpdate(payload);
      if (!decoded) return undefined;
      const { stock: approved, ...offer } = decoded;
      return { usable: true, operation: "UPDATE_STOCK", contractVersion: 3, offer, stock: approved };
    },
  },
  PAUSE: { 1: offerCommand("PAUSE") },
  RESUME: { 1: offerCommand("RESUME") },
  END: { 1: offerCommand("END") },
};

function offerCommand(operation: "PAUSE" | "RESUME" | "END") {
  return (payload: unknown): Usable | undefined => {
    const offer = offerOnly(payload);
    return offer && { usable: true, operation, contractVersion: 1, offer };
  };
}

function refuse(reason: CmssyListingCommandPayloadRefusal): CmssyListingCommandPayload {
  return { usable: false, reason };
}

/**
 * Read the payload of a claimed command by its operation and contract version.
 * `claimCommand` already does this. Use it for a payload you stored yourself.
 */
export function decodeListingCommandPayload(
  command: { operation: string; contractVersion: number },
  payload: unknown,
): CmssyListingCommandPayload {
  if (typeof command?.operation !== "string" || !Object.hasOwn(CONTRACTS, command.operation))
    return refuse("UNSUPPORTED_OPERATION");
  if (!Number.isInteger(command.contractVersion)) return refuse("UNSUPPORTED_VERSION");
  const versions = CONTRACTS[command.operation];
  if (!versions || !Object.hasOwn(versions, command.contractVersion))
    return refuse("UNSUPPORTED_VERSION");
  const result = versions[command.contractVersion]?.(payload);
  if (!result) return refuse("INVALID_PAYLOAD");
  if ("fields" in result && !validSelection(result.fields)) return refuse("INVALID_PAYLOAD");
  return result;
}

function validSelection({ clearFields, values }: CmssyListingCommandFields): boolean {
  const ids = new Set(clearFields);
  if (ids.size !== clearFields.length) return false;
  for (const field of values) {
    if (ids.has(field.fieldId)) return false;
    ids.add(field.fieldId);
    if (field.type !== "MULTI_ENUM" && field.values.length !== 1) return false;
    if (new Set(field.values).size !== field.values.length) return false;
    if ((field.type === "ENUM" || field.type === "MULTI_ENUM") && field.values.some((id) => !id.trim())) return false;
    const value = field.values[0]!;
    if (field.type === "BOOLEAN" && value !== "true" && value !== "false") return false;
    if (field.type === "TEXT" && (!value.trim() || /\p{Cc}/u.test(value))) return false;
    if (field.type === "INTEGER" || field.type === "DECIMAL") {
      if (value.length > 32 || !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)) return false;
      if (field.type === "INTEGER" && (value.includes(".") || !Number.isSafeInteger(Number(value)))) return false;
    }
  }
  return true;
}
