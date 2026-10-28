#!/usr/bin/env node
// Privacy guard — runs on pre-push and in CI.
//
// The README makes a specific, checkable claim: the extension's required host access is your
// own loopback address, and every permission it holds is documented in manifest.shared.mjs.
// This script turns that into a gate, so an undocumented permission fails a push instead of
// shipping.
//
// It checks the GENERATED manifests for both targets, not the source, so a bug in the
// generator is caught too.

import {
  buildManifest,
  CHROME_ONLY_PERMISSIONS,
  GATEWAY_ORIGINS,
  OPTIONAL_HOST_PERMISSIONS,
  PERMISSIONS,
  WEB_ACCESSIBLE_RESOURCES
} from './manifest.shared.mjs'

const TARGETS = ['chrome', 'firefox']

// Anything that grants standing access to the user's browsing. `activeTab` is the
// deliberate alternative to all of these — see manifest.shared.mjs.
const FORBIDDEN_PERMISSIONS = new Set([
  'tabs',
  'history',
  'cookies',
  'downloads',
  'webRequest',
  'webRequestBlocking',
  'browsingData',
  'management',
  'proxy',
  'privacy',
  'nativeMessaging'
])

const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/\*?$/

const failures = []

function check(target) {
  const m = buildManifest(target)
  const at = (msg) => failures.push(`[${target}] ${msg}`)

  // 1. Every host permission must be loopback.
  for (const host of m.host_permissions ?? []) {
    if (host === '<all_urls>' || host === '*://*/*') {
      at(`host_permissions contains "${host}" — the extension must be loopback-only`)
    } else if (!LOOPBACK.test(host)) {
      at(`host_permissions contains a non-loopback origin: "${host}"`)
    }
  }
  if (!(m.host_permissions ?? []).length) {
    at('host_permissions is empty — the gateway origins are required')
  }

  // 2. No standing-access permissions.
  for (const perm of m.permissions ?? []) {
    if (FORBIDDEN_PERMISSIONS.has(perm)) {
      at(`permission "${perm}" grants standing access — use activeTab instead`)
    }
  }

  // 3. No declared content script. Injection is programmatic under activeTab; a declared
  //    script would need <all_urls> and reintroduce standing page access.
  for (const cs of m.content_scripts ?? []) {
    at(
      `declared content_scripts matching ${JSON.stringify(cs.matches)} — inject via chrome.scripting under activeTab instead`
    )
  }

  // 4. No remote code. MV3 forbids it; assert it so a CSP relaxation is a red gate.
  const csp = m.content_security_policy?.extension_pages ?? ''
  if (!csp.includes("script-src 'self'")) {
    at(`content_security_policy.extension_pages must pin script-src to 'self' (got: "${csp}")`)
  }
  if (/https?:\/\//.test(csp)) {
    at(`content_security_policy.extension_pages allows a remote origin: "${csp}"`)
  }

  // 5. The two targets must agree on permissions, EXCEPT for the documented per-target
  //    list. A permission added to one target and missed on the other is the exact drift
  //    this shared-source setup exists to prevent, so the delta is an explicit allowlist
  //    rather than a free-for-all: anything not in PERMISSIONS or the target's documented
  //    extras is a failure, even if it is otherwise harmless.
  const allowed =
    target === 'chrome' ? [...PERMISSIONS, ...CHROME_ONLY_PERMISSIONS] : [...PERMISSIONS]
  const declared = m.permissions ?? []

  for (const perm of declared) {
    if (!allowed.includes(perm)) {
      at(`permission "${perm}" is not in the documented list for this target`)
    }
  }
  for (const perm of PERMISSIONS) {
    if (!declared.includes(perm)) {
      at(`shared permission "${perm}" is missing from this target`)
    }
  }
  if (target === 'firefox') {
    for (const perm of CHROME_ONLY_PERMISSIONS) {
      if (declared.includes(perm)) {
        at(`chrome-only permission "${perm}" leaked into the firefox manifest`)
      }
    }
  }
  // Site access may only ever be OPTIONAL: asked for at runtime from a click, revocable.
  // Anything optional must be exactly the documented list.
  const optional = JSON.stringify(m.optional_host_permissions ?? [])
  if (optional !== JSON.stringify(OPTIONAL_HOST_PERMISSIONS)) {
    at(`optional_host_permissions drifted from the documented list: ${optional}`)
  }
  // No optional API permissions at all. Chrome refuses some (debugger) as optional and drops
  // them silently, so a feature built on one would never be grantable.
  const optionalApi = m.optional_permissions ?? []
  if (optionalApi.length > 0) {
    at(`optional_permissions must stay empty: ${JSON.stringify(optionalApi)}`)
  }
  // 6. A web-accessible resource can be loaded, and probed for, by any page it matches. Only
  //    the documented save offer card, only for http(s) pages.
  const exposed = JSON.stringify(m.web_accessible_resources ?? [])
  if (exposed !== JSON.stringify(WEB_ACCESSIBLE_RESOURCES)) {
    at(`web_accessible_resources drifted from the documented list: ${exposed}`)
  }
  const hosts = JSON.stringify(m.host_permissions)
  if (hosts !== JSON.stringify(GATEWAY_ORIGINS)) {
    at(`host_permissions drifted from the shared list: ${hosts}`)
  }
}

for (const target of TARGETS) {
  check(target)
}

if (failures.length) {
  console.error('Manifest privacy guard FAILED:\n')
  for (const f of failures) {
    console.error(`  - ${f}`)
  }
  console.error('\nSee CLAUDE.md "Security — the rules that are not negotiable".')
  process.exit(1)
}

console.warn(
  `[verify-manifest] OK — ${TARGETS.join(' + ')}: loopback-only, documented permissions, no remote code.`
)
