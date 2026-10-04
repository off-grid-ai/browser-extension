// Field-level validation primitives for vault frames.
//
// Every validator rebuilds its output field by field from an `unknown` input and returns
// null on anything malformed. Nothing is ever cast through: a frame from the native host is
// untrusted input until each field has been checked.

/** Upper bound for any single string field. A note body is the largest legitimate value. */
export const MAX_STRING_LENGTH = 1_000_000
/** Upper bound for array fields (urls, entries, audit groups). */
export const MAX_ARRAY_LENGTH = 10_000

export type Obj = Record<string, unknown>

export function asObject(v: unknown): Obj | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    return null
  }
  return v as Obj
}

export function isString(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MAX_STRING_LENGTH
}

export function isNonEmptyString(v: unknown): v is string {
  return isString(v) && v.length > 0
}

export function isInt(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
}

/** Validate every element; null if the value is not an array or any element fails. */
export function arrayOf<T>(v: unknown, item: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > MAX_ARRAY_LENGTH) {
    return null
  }
  const out: T[] = []
  for (const x of v) {
    const parsed = item(x)
    if (parsed === null) {
      return null
    }
    out.push(parsed)
  }
  return out
}

export function stringOrNull(v: unknown): string | null {
  return isString(v) ? v : null
}

export function nonEmptyStringOrNull(v: unknown): string | null {
  return isNonEmptyString(v) ? v : null
}

/**
 * Read an optional string field. Returns `undefined` when absent, null when present but
 * malformed, otherwise the string. Callers spread it only when defined, which keeps
 * exactOptionalPropertyTypes honest.
 */
export function optionalString(o: Obj, key: string): string | undefined | null {
  const v = o[key]
  if (v === undefined) {
    return undefined
  }
  return isString(v) ? v : null
}

export function optionalBoolean(o: Obj, key: string): boolean | undefined | null {
  const v = o[key]
  if (v === undefined) {
    return undefined
  }
  return typeof v === 'boolean' ? v : null
}

/** Read several required string fields at once. Null if any is missing or malformed. */
export function requiredStrings<K extends string>(
  o: Obj,
  keys: readonly K[]
): Record<K, string> | null {
  const out = {} as Record<K, string>
  for (const k of keys) {
    const v = o[k]
    if (!isString(v)) {
      return null
    }
    out[k] = v
  }
  return out
}

/** Spread helper: `{...opt('folder', folder)}` adds the key only when defined. */
export function opt<K extends string, V>(key: K, v: V | undefined): { [P in K]?: V } {
  return (v === undefined ? {} : { [key]: v }) as { [P in K]?: V }
}
