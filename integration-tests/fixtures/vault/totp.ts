// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// RFC 6238 TOTP (and the RFC 4226 HOTP it is built on) over WebCrypto.
//
// For PREVIEWING a secret the user is adding: scan or paste an otpauth:// URI, show the
// current code so they can confirm it matches the site, then send the secret to the desktop
// in a create/update. Codes for stored entries come from the desktop (`generateTotp`), so
// stored secrets never need to be in the extension at all.

export type TotpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512'

export interface TotpParams {
  readonly algorithm: TotpAlgorithm
  readonly digits: 6 | 7 | 8
  readonly period: number
}

export const DEFAULT_TOTP: TotpParams = { algorithm: 'SHA-1', digits: 6, period: 30 }

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/**
 * RFC 4648 base32. Case-insensitive; spaces, dashes and '=' padding are ignored because
 * sites print secrets in groups ("JBSW Y3DP ..."). Null on any other character.
 */
export function base32Decode(input: string): Uint8Array | null {
  const clean = input.replace(/[\s=-]/g, '').toUpperCase()
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const ch of clean) {
    const v = BASE32.indexOf(ch)
    if (v < 0) {
      return null
    }
    buffer = (buffer << 5) | v
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >>> bits) & 0xff)
    }
  }
  return new Uint8Array(out)
}

export function base32Encode(bytes: Uint8Array): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const b of bytes) {
    buffer = (buffer << 8) | b
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += BASE32[(buffer >>> bits) & 31]
    }
  }
  if (bits > 0) {
    out += BASE32[(buffer << (5 - bits)) & 31]
  }
  return out
}

function counterBytes(counter: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(8)
  let c = counter
  for (let i = 7; i >= 0; i -= 1) {
    buf[i] = c & 0xff
    c = Math.floor(c / 256)
  }
  return buf
}

/** RFC 4226 HOTP: HMAC, dynamic truncation, modulo 10^digits, zero-padded. */
export async function hotp(
  secret: Uint8Array,
  counter: number,
  params: Pick<TotpParams, 'algorithm' | 'digits'> = DEFAULT_TOTP
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(secret),
    { name: 'HMAC', hash: params.algorithm },
    false,
    ['sign']
  )
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes(counter)))
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f
  const bin =
    (((mac[offset] ?? 0) & 0x7f) << 24) |
    ((mac[offset + 1] ?? 0) << 16) |
    ((mac[offset + 2] ?? 0) << 8) |
    (mac[offset + 3] ?? 0)
  return String(bin % 10 ** params.digits).padStart(params.digits, '0')
}

export interface TotpCode {
  readonly code: string
  /** Epoch ms at which this code's time step ends. */
  readonly expiresAt: number
}

/** RFC 6238 TOTP for a raw secret at `nowMs`. */
export async function totp(
  secret: Uint8Array,
  nowMs: number,
  params: TotpParams = DEFAULT_TOTP
): Promise<TotpCode> {
  const step = Math.floor(nowMs / 1000 / params.period)
  const code = await hotp(secret, step, params)
  return { code, expiresAt: (step + 1) * params.period * 1000 }
}

export interface OtpAuth extends TotpParams {
  readonly secret: string
  readonly issuer: string
  readonly account: string
}

const ALGORITHMS: Readonly<Record<string, TotpAlgorithm>> = {
  SHA1: 'SHA-1',
  SHA256: 'SHA-256',
  SHA512: 'SHA-512'
}

function parseDigits(v: string | null): 6 | 7 | 8 | null {
  if (v === null) {
    return 6
  }
  return v === '6' || v === '7' || v === '8' ? (Number(v) as 6 | 7 | 8) : null
}

function parsePeriod(v: string | null): number | null {
  if (v === null) {
    return 30
  }
  const n = Number(v)
  return /^\d+$/.test(v) && n >= 1 && n <= 3600 ? n : null
}

function splitLabel(label: string): { issuer: string; account: string } {
  const i = label.indexOf(':')
  return i < 0
    ? { issuer: '', account: label.trim() }
    : { issuer: label.slice(0, i).trim(), account: label.slice(i + 1).trim() }
}

function safeDecode(s: string): string | null {
  try {
    return decodeURIComponent(s)
  } catch {
    return null
  }
}

/**
 * Parse an otpauth://totp/ URI (Google Authenticator key-uri format). HOTP URIs, unknown
 * algorithms, bad digits/periods and undecodable secrets are all rejected with null.
 */
export function parseOtpAuthUri(uri: string): OtpAuth | null {
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return null
  }
  if (u.protocol !== 'otpauth:' || u.host.toLowerCase() !== 'totp') {
    return null
  }
  const secret = (u.searchParams.get('secret') ?? '').replace(/[\s=-]/g, '').toUpperCase()
  const decoded = base32Decode(secret)
  const algorithm = ALGORITHMS[(u.searchParams.get('algorithm') ?? 'SHA1').toUpperCase()]
  const digits = parseDigits(u.searchParams.get('digits'))
  const period = parsePeriod(u.searchParams.get('period'))
  const label = safeDecode(u.pathname.replace(/^\//, ''))
  if (
    decoded === null ||
    decoded.length === 0 ||
    !algorithm ||
    !digits ||
    !period ||
    label === null
  ) {
    return null
  }
  const { issuer, account } = splitLabel(label)
  return {
    secret,
    algorithm,
    digits,
    period,
    issuer: u.searchParams.get('issuer') ?? issuer,
    account
  }
}

/**
 * Preview code for whatever the user pasted: an otpauth:// URI or a bare base32 secret.
 * Null when it is neither.
 */
export async function previewTotp(input: string, nowMs: number): Promise<TotpCode | null> {
  const trimmed = input.trim()
  const isUri = /^otpauth:/i.test(trimmed)
  const parsed = isUri ? parseOtpAuthUri(trimmed) : null
  if (isUri && parsed === null) {
    return null
  }
  const bytes = base32Decode(parsed?.secret ?? trimmed)
  if (bytes === null || bytes.length === 0) {
    return null
  }
  return totp(bytes, nowMs, parsed ?? DEFAULT_TOTP)
}
