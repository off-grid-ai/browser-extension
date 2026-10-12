import { describe, expect, it } from 'vitest'
import { isFillableUrl, isLoopbackHost, isSameSite, originForRequest, parseOrigin } from './origin'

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

describe('originForRequest', () => {
  it('canonicalises the page origin', () => {
    expect(originForRequest('https://Example.com:443/path?q')).toBe('https://example.com')
  })
  it('null for pages we must not fill', () => {
    expect(originForRequest('http://example.com/')).toBeNull()
    expect(originForRequest('about:blank')).toBeNull()
  })
})
