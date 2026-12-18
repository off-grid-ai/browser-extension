// Beta builds: the identity, version and update feed that keep a beta apart from the public
// extension. Used by .github/workflows/beta.yml; tested in integration-tests/beta.test.ts.
//
// These scripts live under .github/ on purpose. A merge that touches scripts/ ships a public
// release (changesExtension in scripts/release.shared.mjs); a change to the beta path must not.
//
// A beta is a separate extension in both browsers, with its own ID:
//   Chrome  - the Web Store has no beta channel for an item. Google's route is a second item
//             with BETA at the end of its name and the notice below in its description.
//   Firefox - Mozilla has no pre-release channel. The beta is signed on the unlisted channel
//             under its own ID, so it can never replace, block or take a version number from
//             the listed add-on.

export const BETA_NAME = 'Off Grid AI BETA'
// The first sentence is the wording Google asks for. The manifest limit is 132 characters.
export const BETA_DESCRIPTION =
  'THIS EXTENSION IS FOR BETA TESTING. The next version of Off Grid AI, for testers. Connects to your Off Grid AI Desktop.'
export const BETA_GECKO_ID = 'extension-beta@getoffgridai.co'

// A prerelease that is never "latest" and holds one file: the feed Firefox reads for updates.
// The URL is baked into every installed beta, so it must not change.
export const FEED_TAG = 'beta-updates'
export const FEED_FILE = 'firefox-updates.json'
export const FEED_URL = `https://github.com/off-grid-ai/browser-extension/releases/download/${FEED_TAG}/${FEED_FILE}`

const STABLE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/
const BETA_TAG = /^v(\d+)\.(\d+)\.(\d+)-beta\.\d+$/
const PLAIN_VERSION = /^(\d+)\.(\d+)\.(\d+)$/
// Chrome's limit for one part of a version.
const MAX_PART = 65535

const parts = (match) => match.slice(1, 4).map(Number)
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

// The version a beta leads to: one patch above the newest stable tag, or the ref's own version
// when that is higher. Never below an earlier beta, because both stores refuse a version that
// does not go up. The run number is the fourth part, so every run is a new version:
// 0.0.18-beta.7 for people, 0.0.18.7 in the manifest.
export function betaVersion({ refVersion, tags, run }) {
  const own = PLAIN_VERSION.exec(refVersion)
  if (!own) {
    throw new Error(`package.json version must be x.y.z, got "${refVersion}"`)
  }
  const build = Number(run)
  if (!Number.isInteger(build) || build < 1 || build > MAX_PART) {
    throw new Error(`The run number must be 1 to ${MAX_PART}, got "${run}"`)
  }
  let base = parts(own)
  for (const tag of tags) {
    const stable = STABLE_TAG.exec(tag)
    const beta = BETA_TAG.exec(tag)
    let floor = null
    if (stable) {
      const [major, minor, patch] = parts(stable)
      floor = [major, minor, patch + 1]
    } else if (beta) {
      floor = parts(beta)
    }
    if (floor && compare(floor, base) > 0) {
      base = floor
    }
  }
  const next = base.join('.')
  const label = `${next}-beta.${build}`
  return { version: `${next}.${build}`, label, tag: `v${label}` }
}

// The newest stable tag, which the beta's notes start from. Null when there is none.
export function latestStableTag(tags) {
  const stable = tags.filter((tag) => STABLE_TAG.test(tag))
  stable.sort((a, b) => compare(parts(STABLE_TAG.exec(b)), parts(STABLE_TAG.exec(a))))
  return stable[0] ?? null
}

// Turn a built stable manifest into the beta's. Only the identity changes: permissions, host
// access and CSP stay exactly as built, so testers run what will ship.
export function betaManifest(manifest, { target, version, label }) {
  const beta = {
    ...manifest,
    name: BETA_NAME,
    description: BETA_DESCRIPTION,
    version,
    action: { ...manifest.action, default_title: BETA_NAME }
  }
  if (target === 'chrome') {
    return { ...beta, version_name: label }
  }
  const settings = manifest.browser_specific_settings
  return {
    ...beta,
    sidebar_action: { ...manifest.sidebar_action, default_title: BETA_NAME },
    browser_specific_settings: {
      ...settings,
      gecko: { ...settings.gecko, id: BETA_GECKO_ID, update_url: FEED_URL }
    }
  }
}

// The last check before a store sees the package: it must be the beta, whatever was built.
// Returns an error message or null.
export function notBetaReason(manifest, target) {
  if (manifest.name !== BETA_NAME) {
    return `the package is named "${manifest.name}", not "${BETA_NAME}"`
  }
  const id = manifest.browser_specific_settings?.gecko?.id
  if (target === 'firefox' && id !== BETA_GECKO_ID) {
    return `the package has add-on ID "${id}", not "${BETA_GECKO_ID}"`
  }
  return null
}

// Where the Chrome upload goes: skip with a reason, or the settings for the beta item. The
// public item's ID is refused, so a wrong variable can never reach the public listing.
export function chromeBetaTarget(env) {
  const betaId = env.CWS_BETA_EXTENSION_ID?.trim()
  if (!betaId) {
    return { skip: 'CWS_BETA_EXTENSION_ID is not set, so there is no beta item to upload to' }
  }
  const stableId = env.CWS_EXTENSION_ID?.trim()
  if (!stableId) {
    throw new Error('CWS_EXTENSION_ID is not set, so the beta ID cannot be checked against it')
  }
  if (betaId === stableId) {
    throw new Error('CWS_BETA_EXTENSION_ID is the public extension. Use the beta item ID.')
  }
  return { env: { ...env, CWS_EXTENSION_ID: betaId } }
}

export function betaPackageName(target, version) {
  return `offgrid-ai-beta-${version}-${target}.${target === 'firefox-signed' ? 'xpi' : 'zip'}`
}

// Firefox's update manifest with the newest signed beta. The hash makes Firefox refuse any
// file other than the one this run signed.
export function firefoxFeed({ version, link, sha256 }) {
  const update = { version, update_link: link, update_hash: `sha256:${sha256}` }
  return { addons: { [BETA_GECKO_ID]: { updates: [update] } } }
}

export function betaNotes({ ref, sha, since, subjects }) {
  const shown = subjects.slice(0, 60)
  const more = subjects.length - shown.length
  return [
    `Beta for testers, built from \`${ref}\` at ${sha}. It does not change the public extension.`,
    '',
    'How to install it: docs/RELEASE.md, "Install a beta".',
    '',
    since ? `Changes since ${since}:` : 'Changes:',
    '',
    ...(shown.length > 0 ? shown.map((subject) => `- ${subject}`) : ['- None']),
    ...(more > 0 ? [`- and ${more} more`] : []),
    ''
  ].join('\n')
}
