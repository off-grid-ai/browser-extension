import { describe, expect, it } from 'vitest'
import {
  bestRank,
  isFillableUrl,
  isLoopbackHost,
  isSameSite,
  matchRank,
  originForRequest,
  parseOrigin,
  rankMatches
} from './origin'

describe('§6 table: origin matching', () => {
  it('exact origin match -> rank 0', () => {
    expect(matchRank('https://example.com/login?x=1', 'https://example.com/')).toBe(0)
  })

  it('same eTLD+1, different subdomain -> rank 1', () => {
    expect(matchRank('https://accounts.example.com/', 'https://example.com')).toBe(1)
    expect(matchRank('https://example.com/', 'https://www.example.com')).toBe(1)
  })

  it('same host, different port -> rank 1 (same site, not same origin)', () => {
    expect(matchRank('https://example.com:8443/', 'https://example.com')).toBe(1)
  })

  it('different eTLD+1 -> never', () => {
    expect(matchRank('https://evil.com/', 'https://example.com')).toBeNull()
  })

  it('naive suffix lookalike -> never (notexample.com is not example.com)', () => {
    expect(matchRank('https://notexample.com/', 'https://example.com')).toBeNull()
    expect(matchRank('https://example.com.evil.com/', 'https://example.com')).toBeNull()
  })

  it('multi-label public suffix: co.uk sites are distinct', () => {
    expect(matchRank('https://a.co.uk/', 'https://b.co.uk')).toBeNull()
    expect(matchRank('https://login.bank.co.uk/', 'https://bank.co.uk')).toBe(1)
  })

  it('private suffixes: a.github.io and b.github.io are different owners', () => {
    expect(matchRank('https://a.github.io/', 'https://b.github.io')).toBeNull()
    expect(matchRank('https://x.a.github.io/', 'https://a.github.io')).toBe(1)
    expect(matchRank('https://foo.blogspot.com/', 'https://bar.blogspot.com')).toBeNull()
  })

  it('a bare public suffix never matches a site under it', () => {
    expect(matchRank('https://github.io/', 'https://a.github.io')).toBeNull()
  })

  it('IP origin -> exact match only', () => {
    expect(matchRank('https://192.168.1.10/', 'https://192.168.1.10/admin')).toBe(0)
    expect(matchRank('https://192.168.1.10:8443/', 'https://192.168.1.10')).toBeNull()
    expect(matchRank('https://192.168.1.10/', 'https://192.168.1.11')).toBeNull()
    expect(matchRank('https://[2001:db8::1]/', 'https://[2001:db8::1]')).toBe(0)
  })

  it('IP entry never matches a hostname page', () => {
    expect(matchRank('https://example.com/', 'https://93.184.216.34')).toBeNull()
  })

  it('http:// (non-localhost) page -> never, even for an exact entry', () => {
    expect(matchRank('http://example.com/', 'http://example.com')).toBeNull()
  })

  it('http://localhost is allowed, exact only', () => {
    expect(matchRank('http://localhost:3000/', 'http://localhost:3000')).toBe(0)
    expect(matchRank('http://localhost:3000/', 'http://localhost:4000')).toBeNull()
    expect(matchRank('http://127.0.0.1:8080/', 'http://127.0.0.1:8080')).toBe(0)
  })

  it('an https page matches an entry saved on http for the same site at rank 1', () => {
    expect(matchRank('https://example.com/', 'http://example.com')).toBe(1)
  })

  it('entry URLs without a scheme are read as https', () => {
    expect(matchRank('https://example.com/', 'example.com/login')).toBe(0)
    expect(matchRank('https://www.example.com/', 'EXAMPLE.com')).toBe(1)
  })

  it('unparseable or non-http URLs never match', () => {
    expect(matchRank('https://example.com/', '')).toBeNull()
    expect(matchRank('https://example.com/', '   ')).toBeNull()
    expect(matchRank('https://example.com/', 'ftp://example.com')).toBeNull()
    expect(matchRank('https://example.com/', 'http://')).toBeNull()
    expect(matchRank('file:///etc/passwd', 'https://example.com')).toBeNull()
    expect(matchRank('not a url', 'https://example.com')).toBeNull()
  })

  it('internationalised hosts compare in punycode', () => {
    expect(matchRank('https://bücher.example/', 'https://xn--bcher-kva.example')).toBe(0)
  })
})

describe('isFillableUrl (§5 rule 6)', () => {
  it.each([
    'https://example.com',
    'http://localhost',
    'http://localhost:5173/x',
    'http://app.localhost',
    'http://127.0.0.1',
    'http://127.1.2.3:99',
    'http://[::1]:3000'
  ])('fillable: %s', (u) => expect(isFillableUrl(u)).toBe(true))

  it.each([
    'http://example.com',
    'http://192.168.1.1',
    'http://localhost.evil.com',
    'file:///tmp/x.html',
    'data:text/html,<input>',
    'chrome://settings',
    'about:blank',
    'javascript:alert(1)',
    ''
  ])('not fillable: %s', (u) => expect(isFillableUrl(u)).toBe(false))
})

describe('isLoopbackHost', () => {
  it('does not treat lookalikes as loopback', () => {
    expect(isLoopbackHost('localhost.example.com')).toBe(false)
    expect(isLoopbackHost('127.0.0.1.nip.io')).toBe(false)
    expect(isLoopbackHost('LOCALHOST')).toBe(true)
  })
})

describe('isSameSite', () => {
  it('same origin, same eTLD+1, different site', () => {
    expect(isSameSite('https://a.example.com', 'https://a.example.com/x')).toBe(true)
    expect(isSameSite('https://a.example.com', 'https://b.example.com')).toBe(true)
    expect(isSameSite('https://example.com', 'https://evil.com')).toBe(false)
  })
  it('IPs and localhost are same-site only when same-origin', () => {
    expect(isSameSite('https://10.0.0.1', 'https://10.0.0.1:444')).toBe(false)
    expect(isSameSite('http://localhost:1', 'http://localhost:2')).toBe(false)
  })
  it('garbage is never same-site', () => {
    expect(isSameSite('nope', 'nope')).toBe(false)
  })
})

describe('parseOrigin', () => {
  it('returns site null for IP, localhost and bare suffixes', () => {
    expect(parseOrigin('https://10.0.0.1')?.site).toBeNull()
    expect(parseOrigin('http://localhost')?.site).toBeNull()
    expect(parseOrigin('https://co.uk')?.site).toBeNull()
    expect(parseOrigin('https://a.b.example.co.uk')?.site).toBe('example.co.uk')
  })
})

describe('rankMatches', () => {
  const entries = [
    { id: 'other', urls: ['https://evil.com'] },
    { id: 'sub1', urls: ['https://www.example.com'] },
    { id: 'exact', urls: ['https://login.example.com'] },
    { id: 'sub2', urls: ['https://example.com'] },
    { id: 'multi', urls: ['https://nope.com', 'https://login.example.com/x'] },
    { id: 'none', urls: [] }
  ]

  it('drops non-matches, puts exact first, keeps input order within a rank', () => {
    const ranked = rankMatches('https://login.example.com/signin', entries)
    expect(ranked.map((r) => [r.entry.id, r.rank])).toEqual([
      ['exact', 0],
      ['multi', 0],
      ['sub1', 1],
      ['sub2', 1]
    ])
  })

  it('offers nothing on an http page', () => {
    expect(rankMatches('http://login.example.com/', entries)).toEqual([])
  })

  it('bestRank takes the best URL of several', () => {
    expect(
      bestRank('https://a.example.com', ['https://b.example.com', 'https://a.example.com'])
    ).toBe(0)
    expect(bestRank('https://a.example.com', ['https://x.com', 'https://b.example.com'])).toBe(1)
    expect(bestRank('https://a.example.com', [])).toBeNull()
  })
})

describe('originForRequest', () => {
  it('canonicalises the page origin', () => {
    expect(originForRequest('https://Example.com:443/path?q')).toBe('https://example.com')
  })
  it('null for pages we must not fill', () => {
    expect(originForRequest('http://example.com/')).toBeNull()
    expect(originForRequest('about:blank')).toBeNull()
  })
})
