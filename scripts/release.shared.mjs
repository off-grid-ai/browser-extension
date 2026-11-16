// Release packaging: one source of truth for package names, the version checks and the
// store settings, shared by scripts/package.mjs, scripts/publish-chrome.mjs and the
// release workflow. Node built-ins only, so the publish job can run without npm ci.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

export const RELEASE_TARGETS = ['chrome', 'firefox']

// Every setting the Chrome Web Store upload needs. The OAuth client and refresh token come
// from the Google Cloud project that owns the store item (docs/RELEASE.md).
export const CHROME_STORE_SETTINGS = [
  'CWS_PUBLISHER_ID',
  'CWS_EXTENSION_ID',
  'CWS_CLIENT_ID',
  'CWS_CLIENT_SECRET',
  'CWS_REFRESH_TOKEN'
]

// Paths that do not change the shipped extension (docs, CI, markdown, tests and their
// screenshots). A merge that touches only these does not make a release.
const NON_RELEASE_PATHS = [
  /^docs\//,
  /^\.github\//,
  /\.md$/,
  /^e2e\//,
  /^integration-tests\//,
  /^\.claude\//
]

export function changesExtension(paths) {
  return paths.some((path) => path && !NON_RELEASE_PATHS.some((pattern) => pattern.test(path)))
}

// Only a full or short hex commit id reaches git, never an option such as --output=.
export function isCommitSha(value) {
  return typeof value === 'string' && /^[0-9a-f]{7,40}$/.test(value)
}

// Label names from the workflow, as a JSON array. Anything else counts as no labels, so a
// failed label lookup gives a patch bump instead of a failed release.
export function parseLabels(text) {
  try {
    const labels = JSON.parse(text)
    return Array.isArray(labels) ? labels.filter((label) => typeof label === 'string') : []
  } catch {
    return []
  }
}

// A merged PR picks its bump with a release:minor or release:major label. Default: patch.
export function bumpType(labels) {
  if (labels.includes('release:major')) {
    return 'major'
  }
  if (labels.includes('release:minor')) {
    return 'minor'
  }
  return 'patch'
}

export function packageFileName(target, version) {
  return `offgrid-ai-${version}-${target}.zip`
}

// A tag like v0.0.3 must name the version in package.json, so a store upload can never
// carry a version different from the one the tag claims. Returns an error message or null.
export function tagVersionMismatch(tag, version) {
  if (!tag) {
    return null
  }
  const tagged = tag.replace(/^refs\/tags\//, '').replace(/^v/, '')
  if (tagged === version) {
    return null
  }
  return `Tag ${tag} does not match package.json version ${version}. Set the version first.`
}

export function missingStoreSettings(env) {
  return CHROME_STORE_SETTINGS.filter((name) => !env[name]?.trim())
}

export function readStoreSettings(env) {
  const missing = missingStoreSettings(env)
  if (missing.length > 0) {
    throw new Error(`Missing Chrome Web Store settings: ${missing.join(', ')}`)
  }
  return {
    publisherId: env.CWS_PUBLISHER_ID.trim(),
    extensionId: env.CWS_EXTENSION_ID.trim(),
    clientId: env.CWS_CLIENT_ID.trim(),
    clientSecret: env.CWS_CLIENT_SECRET.trim(),
    refreshToken: env.CWS_REFRESH_TOKEN.trim()
  }
}

// Set KEY=value in .env-style text: replace the line if the key is there, else append it.
export function setEnvValue(text, key, value) {
  const line = `${key}=${value}`
  const pattern = new RegExp(`^${key}=.*$`, 'm')
  if (pattern.test(text)) {
    return text.replace(pattern, () => line)
  }
  const base = text === '' || text.endsWith('\n') ? text : `${text}\n`
  return `${base}${line}\n`
}

// Zip one built target with manifest.json at the root, as the stores require. Source maps
// and OS files stay out. Returns the zip path and its SHA-256.
export function packageTarget({ distDir, outDir, target, version }) {
  const buildDir = resolve(distDir, target)
  const manifestPath = resolve(buildDir, 'manifest.json')
  if (!existsSync(manifestPath)) {
    throw new Error(`No ${target} build at ${buildDir}. Run npm run build:${target} first.`)
  }
  const built = JSON.parse(readFileSync(manifestPath, 'utf8')).version
  if (built !== version) {
    throw new Error(`dist/${target} is version ${built}, package.json is ${version}. Rebuild.`)
  }
  mkdirSync(outDir, { recursive: true })
  const zipPath = resolve(outDir, packageFileName(target, version))
  rmSync(zipPath, { force: true })
  execFileSync('zip', ['-X', '-r', '-q', zipPath, '.', '-x', '*.map', '-x', '*.DS_Store'], {
    cwd: buildDir
  })
  const sha256 = createHash('sha256').update(readFileSync(zipPath)).digest('hex')
  return { zipPath, sha256 }
}
