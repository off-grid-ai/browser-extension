import { describe, expect, it } from 'vitest'
import { SCRIBE_ACCESS_PATH } from '../src/shared/writing/contracts'
// @ts-expect-error — .mjs build script, intentionally untyped and shared with node scripts
import {
  buildManifest,
  CHROME_ONLY_PERMISSIONS,
  GATEWAY_ORIGINS,
  PERMISSIONS
} from '../scripts/manifest.shared.mjs'
import { OFFER_CARD_PATH } from '../src/shared/inline/offer-card'
import { PICKER_PATH } from '../src/shared/inline/picker'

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

  it('never requests <all_urls> at install', () => {
    expect(m.host_permissions).not.toContain('<all_urls>')
    expect(JSON.stringify(m.permissions)).not.toContain('<all_urls>')
    expect(m.content_scripts).toBeUndefined()
  })

  it('declares the fill and panel shortcuts', () => {
    expect(Object.keys(m.commands)).toEqual(['open-panel', 'fill-login', 'generate-password'])
    for (const cmd of Object.values(m.commands) as Array<{ suggested_key: { default: string } }>) {
      expect(cmd.suggested_key.default).toMatch(/^Ctrl\+Shift\+/)
    }
  })

  it('offers site access only as an optional, runtime grant', () => {
    expect(m.optional_host_permissions).toEqual(['<all_urls>'])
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

  it('declares every shared permission and nothing undocumented', () => {
    const allowed =
      target === 'chrome' ? [...PERMISSIONS, ...CHROME_ONLY_PERMISSIONS] : [...PERMISSIONS]
    for (const perm of PERMISSIONS) {
      expect(m.permissions, `${perm} missing`).toContain(perm)
    }
    for (const perm of m.permissions) {
      expect(allowed, `${perm} is undocumented for ${target}`).toContain(perm)
    }
    expect(m.host_permissions).toEqual(GATEWAY_ORIGINS)
  })

  it("lets web pages frame only the save offer card, the login picker and Scribe's access button, on http(s) pages", () => {
    // Scribe's word list (english-words.txt) is deliberately not here: no page may read it.
    expect(m.web_accessible_resources).toEqual([
      {
        resources: [OFFER_CARD_PATH, PICKER_PATH, SCRIBE_ACCESS_PATH],
        matches: ['http://*/*', 'https://*/*']
      }
    ])
  })

  it('has no popup: the toolbar icon opens the chat panel', () => {
    expect(m.action).toEqual({ default_title: 'Off Grid AI' })
  })

  it('exposes the chat surface as the same HTML page on both targets', () => {
    const panelPath = m.side_panel?.default_path ?? m.sidebar_action?.default_panel
    expect(panelPath).toBe('src/sidepanel/index.html')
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

  it('declares to AMO what reaches Desktop: page content, the page address, and logins', () => {
    // Data sent to a local app counts as transmitted for AMO. No usage data is declared: the
    // extension sends none, and Desktop's analytics are Desktop's own opt-in.
    expect(firefox.browser_specific_settings.gecko.data_collection_permissions).toEqual({
      required: ['websiteContent', 'browsingActivity', 'authenticationInfo']
    })
    expect(
      firefox.browser_specific_settings.gecko.data_collection_permissions.optional
    ).toBeUndefined()
  })

  it('gives only Firefox a gecko id', () => {
    expect(firefox.browser_specific_settings.gecko.id).toBeTruthy()
    expect(chrome.browser_specific_settings).toBeUndefined()
  })

  it('gives Chrome sidePanel and Firefox sidebar_action for the same page', () => {
    expect(chrome.permissions).toContain('sidePanel')
    expect(chrome.side_panel.default_path).toBe('src/sidepanel/index.html')
    // Firefox has no sidePanel permission — sidebar_action is not permission-gated, and
    // shipping an unknown permission there produces an install warning.
    expect(firefox.permissions).not.toContain('sidePanel')
    expect(firefox.sidebar_action.default_panel).toBe('src/sidepanel/index.html')
    expect(firefox.side_panel).toBeUndefined()
    expect(chrome.sidebar_action).toBeUndefined()
  })

  it('differs ONLY in the documented places', () => {
    // If this fails, a change was made to one target and missed on the other — the exact
    // drift the shared source of truth exists to prevent. Every key stripped here is a
    // difference explained in manifest.shared.mjs; do not add to this list without one.
    const strip = (m: Record<string, unknown>) => {
      const {
        background: _b,
        browser_specific_settings: _g,
        side_panel: _sp,
        sidebar_action: _sa,
        permissions: _p,
        optional_permissions: _op,
        ...rest
      } = m
      return rest
    }
    expect(strip(chrome)).toEqual(strip(firefox))
  })

  it('differs in permissions ONLY by the documented chrome-only list', () => {
    // Stripped from the structural check above, so it gets its own assertion rather than
    // silently escaping verification.
    const extra = chrome.permissions.filter((p: string) => !firefox.permissions.includes(p))
    expect(extra).toEqual(CHROME_ONLY_PERMISSIONS)
    expect(firefox.permissions.filter((p: string) => !chrome.permissions.includes(p))).toEqual([])
  })

  it('asks for no optional API permission; the debugger is required, and on Chrome only', () => {
    // Chrome refuses debugger as optional and drops it, so desktop web tasks require it there.
    // Firefox has no debugger API.
    expect(chrome.optional_permissions).toBeUndefined()
    expect(firefox.optional_permissions).toBeUndefined()
    expect(chrome.permissions).toContain('debugger')
    expect(firefox.permissions).not.toContain('debugger')
  })

  it('rejects an unknown target rather than emitting a silently-wrong manifest', () => {
    expect(() => buildManifest('safari')).toThrow(/unknown target/)
  })
})
