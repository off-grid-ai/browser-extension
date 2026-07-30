import { describe, expect, it } from 'vitest'
// @ts-expect-error — .mjs build script, intentionally untyped and shared with node scripts
import { buildManifest, GATEWAY_ORIGINS, PERMISSIONS } from '../scripts/manifest.shared.mjs'

// The README's privacy claim, asserted. scripts/verify-manifest-permissions.mjs runs the
// same checks as a standalone gate on pre-push and in CI; this file makes them part of the
// ordinary test run too, so the claim breaks a red test at the moment someone edits the
// manifest rather than at push time.

const TARGETS = ['chrome', 'firefox'] as const

describe.each(TARGETS)('%s manifest', (target) => {
  const m = buildManifest(target)

  it('is MV3', () => {
    expect(m.manifest_version).toBe(3)
  })

  it('requests only loopback hosts', () => {
    for (const host of m.host_permissions) {
      expect(host).toMatch(/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/\*$/)
    }
  })

  it('never requests <all_urls>', () => {
    expect(JSON.stringify(m)).not.toContain('<all_urls>')
  })

  it('declares no content script — injection is programmatic under activeTab', () => {
    // A declared content script needs a `matches` pattern, and the only one that makes a
    // "works anywhere" extension work is <all_urls>, which grants standing read access to
    // every site. Do not reintroduce this.
    expect(m.content_scripts).toBeUndefined()
  })

  it.each(['tabs', 'history', 'cookies', 'downloads', 'webRequest', 'nativeMessaging'])(
    'does not request the standing-access permission %s',
    (perm) => {
      expect(m.permissions).not.toContain(perm)
    }
  )

  it('pins the CSP to self, forbidding remote code', () => {
    const csp = m.content_security_policy.extension_pages
    expect(csp).toContain("script-src 'self'")
    expect(csp).not.toMatch(/https?:\/\//)
  })

  it('stays in sync with the shared permission lists', () => {
    expect(m.permissions).toEqual(PERMISSIONS)
    expect(m.host_permissions).toEqual(GATEWAY_ORIGINS)
  })
})

describe('target differences', () => {
  const chrome = buildManifest('chrome')
  const firefox = buildManifest('firefox')

  it('gives Chrome a service worker and Firefox an event page', () => {
    expect(chrome.background.service_worker).toBe('background.js')
    expect(chrome.background.scripts).toBeUndefined()
    expect(firefox.background.scripts).toEqual(['background.js'])
    expect(firefox.background.service_worker).toBeUndefined()
  })

  it('gives only Firefox a gecko id', () => {
    expect(firefox.browser_specific_settings.gecko.id).toBeTruthy()
    expect(chrome.browser_specific_settings).toBeUndefined()
  })

  it('differs ONLY in the documented places', () => {
    // If this fails, a change was made to one target and missed on the other — the exact
    // drift the shared source of truth exists to prevent.
    const strip = (m: Record<string, unknown>) => {
      const { background: _b, browser_specific_settings: _g, ...rest } = m
      return rest
    }
    expect(strip(chrome)).toEqual(strip(firefox))
  })

  it('rejects an unknown target rather than emitting a silently-wrong manifest', () => {
    expect(() => buildManifest('safari')).toThrow(/unknown target/)
  })
})
