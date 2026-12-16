import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error — .mjs release script, intentionally untyped and shared with node scripts
import { buildManifest } from '../scripts/manifest.shared.mjs'
// @ts-expect-error — .mjs release script, intentionally untyped and shared with node scripts
import { changesExtension } from '../scripts/release.shared.mjs'
// @ts-expect-error — .mjs release script, intentionally untyped and shared with node scripts
import {
  BETA_DESCRIPTION,
  BETA_GECKO_ID,
  BETA_NAME,
  betaManifest,
  betaNotes,
  betaPackageName,
  betaVersion,
  chromeBetaTarget,
  FEED_FILE,
  FEED_TAG,
  FEED_URL,
  firefoxFeed,
  latestStableTag,
  notBetaReason
} from '../.github/beta/beta.shared.mjs'

// The beta path (.github/workflows/beta.yml). What matters: a beta is never the public
// extension, its version always goes up, and a missing setting skips instead of failing.

const BETA_DIR = resolve(__dirname, '../.github/beta')
const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8')

describe('betaVersion', () => {
  const tags = ['v0.0.9', 'v0.0.17', 'v0.0.16', 'beta-updates', 'junk']

  it('leads to the patch after the newest stable tag', () => {
    expect(betaVersion({ refVersion: '0.0.17', tags, run: '7' })).toEqual({
      version: '0.0.18.7',
      label: '0.0.18-beta.7',
      tag: 'v0.0.18-beta.7'
    })
  })

  it('does not go down for a ref cut from an older release', () => {
    expect(betaVersion({ refVersion: '0.0.12', tags, run: 8 }).version).toBe('0.0.18.8')
  })

  it('does not go below an earlier beta', () => {
    const withBeta = [...tags, 'v0.1.0-beta.3']
    expect(betaVersion({ refVersion: '0.0.17', tags: withBeta, run: 9 }).version).toBe('0.1.0.9')
  })

  it('keeps a higher version set on the ref', () => {
    expect(betaVersion({ refVersion: '1.0.0', tags, run: 1 }).version).toBe('1.0.0.1')
  })

  it('refuses versions and run numbers a store would refuse', () => {
    expect(() => betaVersion({ refVersion: '1.0.0-rc1', tags, run: 1 })).toThrow(/x\.y\.z/)
    for (const run of ['', '0', 'x', '1.5', 65536]) {
      expect(() => betaVersion({ refVersion: '1.0.0', tags, run })).toThrow(/run number/)
    }
  })
})

describe('latestStableTag', () => {
  it('compares by number and ignores betas', () => {
    expect(latestStableTag(['v0.0.9', 'v0.0.17', 'v0.0.18-beta.2', 'beta-updates'])).toBe('v0.0.17')
    expect(latestStableTag(['v0.0.18-beta.2'])).toBeNull()
  })
})

describe.each(['chrome', 'firefox'] as const)('%s beta manifest', (target) => {
  const stable = buildManifest(target)
  const beta = betaManifest(stable, { target, version: '0.0.18.7', label: '0.0.18-beta.7' })

  it('is labelled as Google requires, within the description limit', () => {
    expect(beta.name).toBe(BETA_NAME)
    expect(beta.name).toMatch(/BETA$/)
    expect(beta.description).toContain('THIS EXTENSION IS FOR BETA TESTING')
    expect(BETA_DESCRIPTION.length).toBeLessThanOrEqual(132)
    expect(beta.version).toBe('0.0.18.7')
  })

  it('changes identity only, never permissions, hosts or CSP', () => {
    const changed = Object.keys(beta).filter(
      (key) => JSON.stringify(beta[key]) !== JSON.stringify(stable[key])
    )
    const identity = ['name', 'version', 'description', 'action']
    const own =
      target === 'chrome' ? ['version_name'] : ['sidebar_action', 'browser_specific_settings']
    expect(changed.sort()).toEqual([...identity, ...own].sort())
  })

  it('passes the last check, and the public build does not', () => {
    expect(notBetaReason(beta, target)).toBeNull()
    expect(notBetaReason(stable, target)).toMatch(/not "Off Grid AI BETA"/)
  })
})

describe('Firefox beta identity', () => {
  const stable = buildManifest('firefox')
  const beta = betaManifest(stable, { target: 'firefox', version: '0.0.18.7', label: 'x' })
  const gecko = beta.browser_specific_settings.gecko

  it('has its own add-on ID and its own update feed', () => {
    expect(gecko.id).toBe(BETA_GECKO_ID)
    expect(gecko.id).not.toBe(stable.browser_specific_settings.gecko.id)
    expect(gecko.update_url).toBe(FEED_URL)
    expect(gecko.data_collection_permissions).toEqual(
      stable.browser_specific_settings.gecko.data_collection_permissions
    )
  })

  it('leaves the public manifest without an update_url, which Mozilla refuses there', () => {
    expect(stable.browser_specific_settings.gecko.update_url).toBeUndefined()
  })

  it('refuses a beta name with the public add-on ID', () => {
    expect(notBetaReason({ ...stable, name: BETA_NAME }, 'firefox')).toMatch(/add-on ID/)
  })

  it('writes the feed Firefox reads, pinned to the signed file', () => {
    const link = 'https://example.test/a.xpi'
    expect(firefoxFeed({ version: '0.0.18.7', link, sha256: 'ab' })).toEqual({
      addons: {
        [BETA_GECKO_ID]: {
          updates: [{ version: '0.0.18.7', update_link: link, update_hash: 'sha256:ab' }]
        }
      }
    })
  })
})

describe('chromeBetaTarget', () => {
  it('skips when no beta item is set', () => {
    expect(chromeBetaTarget({ CWS_EXTENSION_ID: 'stable' }).skip).toMatch(/CWS_BETA_EXTENSION_ID/)
    expect(
      chromeBetaTarget({ CWS_EXTENSION_ID: 's', CWS_BETA_EXTENSION_ID: ' ' }).skip
    ).toBeTruthy()
  })

  it('refuses the public item, and an ID it cannot check', () => {
    expect(() =>
      chromeBetaTarget({ CWS_EXTENSION_ID: 'same', CWS_BETA_EXTENSION_ID: 'same\n' })
    ).toThrow(/public extension/)
    expect(() => chromeBetaTarget({ CWS_BETA_EXTENSION_ID: 'beta' })).toThrow(/CWS_EXTENSION_ID/)
  })

  it('points the store client at the beta item', () => {
    const { env } = chromeBetaTarget({ CWS_EXTENSION_ID: 'stable', CWS_BETA_EXTENSION_ID: 'beta' })
    expect(env.CWS_EXTENSION_ID).toBe('beta')
  })
})

describe('betaNotes', () => {
  it('names the ref, the commit and the changes', () => {
    const notes = betaNotes({ ref: 'release/x', sha: 'abc1234', since: 'v0.0.17', subjects: ['a'] })
    expect(notes).toContain('`release/x` at abc1234')
    expect(notes).toContain('Changes since v0.0.17:\n\n- a')
  })

  it('caps a long list and handles an empty one', () => {
    const subjects = Array.from({ length: 65 }, (_, i) => `c${i}`)
    expect(betaNotes({ ref: 'r', sha: 's', since: null, subjects })).toContain('- and 5 more')
    expect(betaNotes({ ref: 'r', sha: 's', since: null, subjects: [] })).toContain('- None')
  })
})

describe('the beta scripts', () => {
  let dir: string
  // PATH only. A git hook exports GIT_DIR, which would point these commands at the real repo.
  const env = (extra: Record<string, string> = {}) => ({ PATH: process.env.PATH ?? '', ...extra })
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...args], {
      cwd: dir,
      env: env()
    })
  const run = (script: string, args: string[], extra: Record<string, string> = {}) =>
    execFileSync('node', [join(BETA_DIR, script), ...args], {
      cwd: dir,
      env: env(extra),
      encoding: 'utf8',
      stdio: 'pipe'
    })

  // A checkout of a ref that knows nothing about betas, already built.
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'beta-'))
    git('init', '-q')
    writeFileSync(join(dir, '.gitignore'), 'dist/\n')
    writeFileSync(join(dir, 'package.json'), '{"version":"0.0.17"}')
    git('add', '.')
    git('commit', '-qm', 'chore(release): v0.0.17')
    git('tag', 'v0.0.17')
    git('commit', '-qm', 'feat: a new thing', '--allow-empty')
    for (const target of ['chrome', 'firefox']) {
      mkdirSync(join(dir, 'dist', target), { recursive: true })
      writeFileSync(
        join(dir, 'dist', target, 'manifest.json'),
        JSON.stringify(buildManifest(target))
      )
    }
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const packageBeta = () => {
    const output = join(dir, 'dist', 'output.txt')
    run('package-beta.mjs', [], { BETA_REF: 'release/x', RUN_NUMBER: '7', GITHUB_OUTPUT: output })
    return readFileSync(output, 'utf8')
  }
  const zip = (target: string) => join(dir, 'dist', 'packages', betaPackageName(target, '0.0.18.7'))
  const zipped = (target: string) =>
    JSON.parse(execFileSync('unzip', ['-p', zip(target), 'manifest.json'], { encoding: 'utf8' }))

  it('packages both targets as the beta, with notes and outputs', () => {
    const output = packageBeta()
    expect(output).toContain('version=0.0.18.7\nlabel=0.0.18-beta.7\ntag=v0.0.18-beta.7\nsha=')
    expect(zipped('chrome')).toMatchObject({ name: BETA_NAME, version_name: '0.0.18-beta.7' })
    expect(zipped('firefox').browser_specific_settings.gecko.id).toBe(BETA_GECKO_ID)
    const notes = readFileSync(join(dir, 'dist', 'beta-notes.md'), 'utf8')
    expect(notes).toContain('- feat: a new thing')
    expect(notes).not.toContain('chore(release)')
  })

  it('skips the Chrome upload with a clear message when there is no beta item', () => {
    packageBeta()
    expect(run('publish-chrome-beta.mjs', [zip('chrome')])).toContain(
      'CWS_BETA_EXTENSION_ID is not set'
    )
  })

  it('refuses to upload a package that is not the beta', () => {
    execFileSync('zip', ['-qj', 'stable.zip', 'dist/chrome/manifest.json'], { cwd: dir })
    const ids = { CWS_EXTENSION_ID: 'stable', CWS_BETA_EXTENSION_ID: 'beta' }
    expect(() => run('publish-chrome-beta.mjs', ['stable.zip'], ids)).toThrow()
  })

  it('refuses to sign the public Firefox build, and accepts the beta', () => {
    expect(() => run('check-firefox-beta.mjs', ['dist/firefox'])).toThrow(/Refusing to sign/)
    packageBeta()
    expect(() => run('check-firefox-beta.mjs', ['dist/firefox'])).not.toThrow()
  })

  it('hashes the signed file into the feed', () => {
    writeFileSync(join(dir, 'a.xpi'), 'signed')
    run('firefox-feed.mjs', ['a.xpi', '0.0.18.7', 'https://example.test/a.xpi', 'feed.json'])
    const feed = JSON.parse(readFileSync(join(dir, 'feed.json'), 'utf8'))
    const sha256 = createHash('sha256').update('signed').digest('hex')
    expect(feed.addons[BETA_GECKO_ID].updates[0].update_hash).toBe(`sha256:${sha256}`)
  })
})

describe('the beta workflow', () => {
  const workflow = read('.github/workflows/beta.yml')

  it('starts only by hand', () => {
    expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:\n/m)
    expect(workflow).not.toMatch(/^ {2}(push|pull_request|schedule|release|workflow_run):/m)
  })

  it('never uses the public store path', () => {
    expect(workflow).not.toContain('--channel listed')
    expect(workflow).not.toContain('scripts/publish-chrome.mjs')
    expect(workflow).not.toMatch(/environment: (chrome-web-store|firefox-add-ons)\s*$/m)
  })

  it('marks every GitHub release it creates as a prerelease that is not latest', () => {
    const creates = workflow.match(/gh release create/g) ?? []
    expect(creates.length).toBeGreaterThan(0)
    expect(workflow.match(/--prerelease --latest=false/g)).toHaveLength(creates.length)
  })

  it('publishes the feed where installed betas look for it', () => {
    expect(workflow).toContain(`gh release upload ${FEED_TAG} ${FEED_FILE} --clobber`)
  })

  it('can change without shipping a public release', () => {
    expect(changesExtension(['.github/beta/beta.shared.mjs', '.github/workflows/beta.yml'])).toBe(
      false
    )
  })
})
