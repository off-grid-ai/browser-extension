// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TOTP,
  base32Decode,
  base32Encode,
  hotp,
  parseOtpAuthUri,
  previewTotp,
  totp,
  type TotpAlgorithm
} from './totp'

const ascii = (s: string): Uint8Array => new TextEncoder().encode(s)

// RFC 6238 Appendix B seeds.
const SEEDS: Record<TotpAlgorithm, Uint8Array> = {
  'SHA-1': ascii('12345678901234567890'),
  'SHA-256': ascii('12345678901234567890123456789012'),
  'SHA-512': ascii('1234567890123456789012345678901234567890123456789012345678901234')
}

// RFC 6238 Appendix B: time (s), SHA-1, SHA-256, SHA-512, all 8 digits.
const VECTORS: readonly (readonly [number, string, string, string])[] = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826']
]

describe('RFC 6238 Appendix B', () => {
  for (const [t, sha1, sha256, sha512] of VECTORS) {
    it.each([
      ['SHA-1', sha1],
      ['SHA-256', sha256],
      ['SHA-512', sha512]
    ] as const)(`T=${t} %s`, async (algorithm, expected) => {
      const r = await totp(SEEDS[algorithm], t * 1000, { algorithm, digits: 8, period: 30 })
      expect(r.code).toBe(expected)
    })
  }

  it('expiresAt is the end of the 30 s step', async () => {
    const r = await totp(SEEDS['SHA-1'], 59_000, { algorithm: 'SHA-1', digits: 8, period: 30 })
    expect(r.expiresAt).toBe(60_000)
  })
})

describe('RFC 4226 Appendix D (HOTP)', () => {
  const expected = [
    '755224',
    '287082',
    '359152',
    '969429',
    '338314',
    '254676',
    '287922',
    '162583',
    '399871',
    '520489'
  ]
  it.each(expected.map((code, counter) => [counter, code] as const))(
    'counter %i -> %s',
    async (counter, code) => {
      expect(await hotp(SEEDS['SHA-1'], counter)).toBe(code)
    }
  )

  it('defaults to 6 digits SHA-1 30 s', () => {
    expect(DEFAULT_TOTP).toEqual({ algorithm: 'SHA-1', digits: 6, period: 30 })
  })
})

describe('base32 (RFC 4648 section 10 vectors)', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI']
  ]
  it.each(cases)('encode %j -> %s', (plain, enc) => {
    expect(base32Encode(ascii(plain))).toBe(enc)
  })
  it.each(cases)('decode %j <- %s', (plain, enc) => {
    expect(new TextDecoder().decode(base32Decode(enc) ?? new Uint8Array())).toBe(plain)
  })
  it('decode ignores case, spaces, dashes and padding', () => {
    expect(base32Decode('mzxw 6ytb-oi======')).toEqual(ascii('foobar'))
  })
  it('decode rejects characters outside the alphabet', () => {
    expect(base32Decode('MZXW1')).toBeNull()
    expect(base32Decode('MZXW8')).toBeNull()
  })
  it('round-trips random bytes', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(37))
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes)
  })
})

describe('parseOtpAuthUri', () => {
  const SECRET = base32Encode(SEEDS['SHA-1'])

  it('parses a full URI', () => {
    expect(
      parseOtpAuthUri(
        `otpauth://totp/Example%20Co:demo@example.com?secret=${SECRET}&issuer=Example&algorithm=SHA256&digits=8&period=60`
      )
    ).toEqual({
      secret: SECRET,
      algorithm: 'SHA-256',
      digits: 8,
      period: 60,
      issuer: 'Example',
      account: 'demo@example.com'
    })
  })

  it('applies defaults and takes issuer from the label when no param', () => {
    expect(parseOtpAuthUri(`otpauth://totp/ACME:alice?secret=${SECRET.toLowerCase()}`)).toEqual({
      secret: SECRET,
      algorithm: 'SHA-1',
      digits: 6,
      period: 30,
      issuer: 'ACME',
      account: 'alice'
    })
  })

  it('label without issuer', () => {
    expect(parseOtpAuthUri(`otpauth://totp/alice?secret=${SECRET}`)).toMatchObject({
      issuer: '',
      account: 'alice'
    })
  })

  it.each([
    ['not a url', 'nope'],
    ['wrong scheme', `https://totp/a?secret=${SECRET}`],
    ['hotp', `otpauth://hotp/a?secret=${SECRET}&counter=1`],
    ['missing secret', 'otpauth://totp/a'],
    ['bad secret', 'otpauth://totp/a?secret=!!!!'],
    ['bad algorithm', `otpauth://totp/a?secret=${SECRET}&algorithm=MD5`],
    ['bad digits', `otpauth://totp/a?secret=${SECRET}&digits=9`],
    ['zero period', `otpauth://totp/a?secret=${SECRET}&period=0`],
    ['non-numeric period', `otpauth://totp/a?secret=${SECRET}&period=3x`],
    ['bad percent-encoding', `otpauth://totp/%E0%A4%A?secret=${SECRET}`]
  ])('rejects %s', (_name, uri) => {
    expect(parseOtpAuthUri(uri)).toBeNull()
  })
})

describe('previewTotp', () => {
  const SECRET = base32Encode(SEEDS['SHA-1'])

  it('accepts a bare base32 secret', async () => {
    const r = await previewTotp(` ${SECRET} `, 59_000)
    expect(r?.code).toBe('287082')
  })

  it('accepts an otpauth URI and honours its params', async () => {
    const r = await previewTotp(`otpauth://totp/a?secret=${SECRET}&digits=8`, 59_000)
    expect(r?.code).toBe('94287082')
  })

  it.each(['', 'not base32!', 'otpauth://totp/a?secret=!!'])('returns null for %j', async (s) => {
    expect(await previewTotp(s, 0)).toBeNull()
  })
})
