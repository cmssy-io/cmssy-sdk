// Undefined means invalid. JSON has no undefined, so it never is a value.
export type Decoder<T> = (value: unknown) => T | undefined;
export type Shape<T> = { [K in keyof T]-?: Decoder<T[K]> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Exactly these keys: an extra one is a contract this SDK does not know.
export function shape<T>(fields: Shape<T>): Decoder<T> {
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

export function list<T>(item: Decoder<T>): Decoder<T[]> {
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

export function nullable<T>(inner: Decoder<T>): Decoder<T | null> {
  return (value) => (value === null ? null : inner(value));
}

export function oneOf<const T extends string>(...allowed: T[]): Decoder<T> {
  return (value) => allowed.find((entry) => entry === value);
}

export function matching(pattern: RegExp): Decoder<string> {
  return (value) => (typeof value === "string" && pattern.test(value) ? value : undefined);
}

export const count: Decoder<number> = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
export const digest = matching(/^[0-9a-f]{64}$/);
export const counter: Decoder<number> = (value) => {
  const n = count(value);
  return n !== undefined && n <= 2147483647 ? n : undefined;
};
