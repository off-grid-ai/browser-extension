import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error — .mjs release script, intentionally untyped and shared with node scripts
import {
  bumpType,
  changesExtension,
  CHROME_STORE_SETTINGS,
  isCommitSha,
  missingStoreSettings,
  parseLabels,
  packageFileName,
  packageTarget,
  readStoreSettings,
  setEnvValue,
  tagVersionMismatch
} from '../scripts/release.shared.mjs'
// @ts-expect-error — .mjs release script, intentionally untyped and shared with node scripts
import {
  CHROME_STORE_SCOPE,
  consentUrl,
  createChromeStoreClient,
  exchangeCode,
  pendingSubmission,
  releaseToChromeStore
} from '../scripts/chrome-store.mjs'

// The release scripts that zip the extension and send it to the Chrome Web Store. The store
// client runs for real against a local stub that speaks the v2 API shapes we depend on.

const SETTINGS_ENV = {
  CWS_PUBLISHER_ID: 'pub-1',
  CWS_EXTENSION_ID: 'ext-1',
  CWS_CLIENT_ID: 'client-1',
  CWS_CLIENT_SECRET: 'secret-1',
  CWS_REFRESH_TOKEN: 'refresh-1'
}

describe('release naming and checks', () => {
  it('names packages by version and target', () => {
    expect(packageFileName('chrome', '1.2.3')).toBe('offgrid-ai-1.2.3-chrome.zip')
  })

  it('accepts a tag that names the package version', () => {
    expect(tagVersionMismatch('v1.2.3', '1.2.3')).toBeNull()
    expect(tagVersionMismatch('refs/tags/v1.2.3', '1.2.3')).toBeNull()
    expect(tagVersionMismatch('', '1.2.3')).toBeNull()
    expect(tagVersionMismatch(undefined, '1.2.3')).toBeNull()
  })

  it('refuses a tag that names another version', () => {
    expect(tagVersionMismatch('v1.2.4', '1.2.3')).toMatch(/does not match/)
  })

  it('lists every missing or blank store setting', () => {
    expect(missingStoreSettings({})).toEqual(CHROME_STORE_SETTINGS)
    expect(missingStoreSettings({ ...SETTINGS_ENV, CWS_REFRESH_TOKEN: '  ' })).toEqual([
      'CWS_REFRESH_TOKEN'
    ])
    expect(() => readStoreSettings({ CWS_PUBLISHER_ID: 'x' })).toThrow(/CWS_EXTENSION_ID/)
  })

  it('trims pasted settings', () => {
    const settings = readStoreSettings({ ...SETTINGS_ENV, CWS_REFRESH_TOKEN: 'refresh-1\n' })
    expect(settings.refreshToken).toBe('refresh-1')
    expect(settings.extensionId).toBe('ext-1')
  })
})

describe('release on merge', () => {
  it('releases when a merge changes extension files', () => {
    expect(changesExtension(['src/background/index.ts'])).toBe(true)
    expect(changesExtension(['docs/RELEASE.md', 'package.json'])).toBe(true)
    expect(changesExtension(['scripts/build-manifest.mjs'])).toBe(true)
  })

  it('does not release for docs, CI, markdown, tests or screenshots only', () => {
    expect(
      changesExtension([
        'docs/RELEASE.md',
        '.github/workflows/ci.yml',
        'README.md',
        'e2e/screenshots/panel.png',
        'e2e/vault.spec.ts',
        'integration-tests/release.test.ts',
        ''
      ])
    ).toBe(false)
    expect(changesExtension([])).toBe(false)
  })

  it('accepts only hex commit ids as the diff range', () => {
    expect(isCommitSha('f0ca135')).toBe(true)
    expect(isCommitSha('c778c149fce0e1701c265290c7dda479e341e294')).toBe(true)
    expect(isCommitSha('--output=/tmp/x')).toBe(false)
    expect(isCommitSha('HEAD')).toBe(false)
    expect(isCommitSha('abc')).toBe(false)
    expect(isCommitSha(undefined)).toBe(false)
  })

  it('reads PR labels, and treats an API error body as no labels', () => {
    expect(parseLabels('["release:minor","bug"]')).toEqual(['release:minor', 'bug'])
    expect(parseLabels('[]')).toEqual([])
    expect(
      parseLabels('{"message":"Resource not accessible by integration","status":"403"}[]')
    ).toEqual([])
    expect(parseLabels('{"message":"x"}')).toEqual([])
    expect(parseLabels('[1,"release:major"]')).toEqual(['release:major'])
    expect(parseLabels('')).toEqual([])
  })

  it('bumps patch by default, minor or major by PR label', () => {
    expect(bumpType([])).toBe('patch')
    expect(bumpType(['bug', 'release:minor'])).toBe('minor')
    expect(bumpType(['release:minor', 'release:major'])).toBe('major')
  })
})

describe('pendingSubmission', () => {
  const status = (state: string) => ({
    submittedItemRevisionStatus: { state, distributionChannels: [{ crxVersion: '1.0.1' }] }
  })

  it('reports a submission in review or staged', () => {
    expect(pendingSubmission(status('PENDING_REVIEW'))).toEqual({
      state: 'PENDING_REVIEW',
      version: '1.0.1'
    })
    expect(pendingSubmission(status('STAGED'))?.state).toBe('STAGED')
  })

  it('reports nothing when no submission blocks a new one', () => {
    expect(pendingSubmission({})).toBeNull()
    expect(pendingSubmission(undefined)).toBeNull()
    expect(pendingSubmission(status('REJECTED'))).toBeNull()
  })

  it('names an unknown version when the store gives none', () => {
    expect(
      pendingSubmission({ submittedItemRevisionStatus: { state: 'PENDING_REVIEW' } })?.version
    ).toBe('unknown')
  })
})

describe('setEnvValue', () => {
  it('replaces an existing key, empty or set', () => {
    expect(setEnvValue('A=1\nB=\nC=3\n', 'B', 'x')).toBe('A=1\nB=x\nC=3\n')
    expect(setEnvValue('A=1\nB=old\n', 'B', 'new')).toBe('A=1\nB=new\n')
  })

  it('appends a missing key, adding a newline if the text lacks one', () => {
    expect(setEnvValue('', 'B', 'x')).toBe('B=x\n')
    expect(setEnvValue('A=1', 'B', 'x')).toBe('A=1\nB=x\n')
  })

  it('writes a value with $ characters as is', () => {
    expect(setEnvValue('B=\n', 'B', 'a$&b$1')).toBe('B=a$&b$1\n')
  })
})

describe('consentUrl', () => {
  it('asks for offline store access with forced consent and the given state', () => {
    const url = new URL(
      consentUrl({ clientId: 'client-1', redirectUri: 'http://127.0.0.1:1/cb', state: 's1' })
    )
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-1',
      redirect_uri: 'http://127.0.0.1:1/cb',
      response_type: 'code',
      scope: CHROME_STORE_SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      state: 's1'
    })
  })
})

describe('packageTarget', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'oga-package-'))
    mkdirSync(join(dir, 'dist', 'chrome', 'assets'), { recursive: true })
    writeFileSync(join(dir, 'dist', 'chrome', 'manifest.json'), '{"version":"1.2.3"}')
    writeFileSync(join(dir, 'dist', 'chrome', 'assets', 'app.js'), 'export {}')
    writeFileSync(join(dir, 'dist', 'chrome', 'assets', 'app.js.map'), '{}')
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const run = (version: string) =>
    packageTarget({
      distDir: join(dir, 'dist'),
      outDir: join(dir, 'out'),
      target: 'chrome',
      version
    })

  it('zips the build with manifest.json at the root and no source maps', () => {
    const { zipPath, sha256 } = run('1.2.3')
    expect(zipPath).toBe(join(dir, 'out', 'offgrid-ai-1.2.3-chrome.zip'))
    expect(sha256).toMatch(/^[0-9a-f]{64}$/)
    const entries = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).split('\n')
    expect(entries).toContain('manifest.json')
    expect(entries).toContain('assets/app.js')
    expect(entries).not.toContain('assets/app.js.map')
  })

  it('refuses a build whose version differs from package.json', () => {
    expect(() => run('1.2.4')).toThrow(/Rebuild/)
  })

  it('refuses a target that was not built', () => {
    expect(() =>
      packageTarget({ distDir: join(dir, 'dist'), outDir: dir, target: 'firefox', version: '1' })
    ).toThrow(/npm run build:firefox/)
  })
})

type Seen = { method: string; url: string; auth: string; type: string; body: string }
type Reply = { status: number; body: unknown }

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

describe('Chrome Web Store client', () => {
  let server: Server
  let base: string
  let seen: Seen[]
  let replies: Record<string, Reply[]>

  beforeEach(async () => {
    seen = []
    replies = {}
    server = createServer(async (req, res) => {
      const body = await readBody(req)
      const path = (req.url ?? '').split('?')[0] ?? ''
      seen.push({
        method: req.method ?? '',
        url: path,
        auth: req.headers.authorization ?? '',
        type: req.headers['content-type'] ?? '',
        body
      })
      const reply = replies[path]?.shift() ?? { status: 404, body: { error: { message: 'nope' } } }
      res.writeHead(reply.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(reply.body))
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(() => new Promise<void>((done) => server.close(() => done())))

  const ITEM = '/v2/publishers/pub-1/items/ext-1'
  const client = () =>
    createChromeStoreClient({
      settings: readStoreSettings(SETTINGS_ENV),
      apiBase: base,
      tokenUrl: `${base}/token`
    })
  const zip = Buffer.from('PK-fake-zip')

  function storeReplies(extra: Record<string, Reply[]> = {}) {
    replies = {
      '/token': [{ status: 200, body: { access_token: 'at-1', expires_in: 3600 } }],
      [`/upload${ITEM}:upload`]: [
        { status: 200, body: { itemId: 'ext-1', crxVersion: '1.2.3', uploadState: 'SUCCEEDED' } }
      ],
      [`${ITEM}:publish`]: [{ status: 200, body: { itemId: 'ext-1', state: 'PENDING_REVIEW' } }],
      ...extra
    }
  }

  it('trades the refresh token, uploads the zip, and submits it for review', async () => {
    storeReplies()
    const result = await releaseToChromeStore(client(), { zip, mode: 'publish' })
    expect(result).toEqual({
      skipped: null,
      uploaded: '1.2.3',
      state: 'PENDING_REVIEW',
      warnings: []
    })

    const [token, upload, publish] = seen
    expect(new URLSearchParams(token?.body)).toEqual(
      new URLSearchParams({
        client_id: 'client-1',
        client_secret: 'secret-1',
        refresh_token: 'refresh-1',
        grant_type: 'refresh_token'
      })
    )
    expect(upload).toMatchObject({ method: 'POST', auth: 'Bearer at-1', body: 'PK-fake-zip' })
    expect(publish?.auth).toBe('Bearer at-1')
    expect(JSON.parse(publish?.body ?? '')).toEqual({ publishType: 'DEFAULT_PUBLISH' })
  })

  it('skips without uploading when a submission is already in review', async () => {
    storeReplies({
      [`${ITEM}:fetchStatus`]: [
        {
          status: 200,
          body: {
            submittedItemRevisionStatus: {
              state: 'PENDING_REVIEW',
              distributionChannels: [{ crxVersion: '1.2.2' }]
            }
          }
        }
      ]
    })
    const result = await releaseToChromeStore(client(), {
      zip,
      mode: 'publish',
      skipIfPending: true
    })
    expect(result.skipped).toEqual({ state: 'PENDING_REVIEW', version: '1.2.2' })
    expect(seen.map((s) => s.url)).toEqual(['/token', `${ITEM}:fetchStatus`])
  })

  it('submits when skipIfPending finds nothing in review', async () => {
    storeReplies({ [`${ITEM}:fetchStatus`]: [{ status: 200, body: {} }] })
    const result = await releaseToChromeStore(client(), {
      zip,
      mode: 'publish',
      skipIfPending: true
    })
    expect(result.state).toBe('PENDING_REVIEW')
    expect(seen.map((s) => s.url)).toContain(`${ITEM}:publish`)
  })

  it('stages the release when asked, and reports store warnings', async () => {
    storeReplies({
      [`${ITEM}:publish`]: [
        {
          status: 200,
          body: { state: 'PENDING_REVIEW', warningInfo: { warnings: [{ description: 'w1' }] } }
        }
      ]
    })
    const result = await releaseToChromeStore(client(), { zip, mode: 'staged' })
    expect(JSON.parse(seen.at(-1)?.body ?? '')).toEqual({ publishType: 'STAGED_PUBLISH' })
    expect(result.warnings).toEqual(['w1'])
  })

  it('stops after the upload in upload mode', async () => {
    storeReplies()
    const result = await releaseToChromeStore(client(), { zip, mode: 'upload' })
    expect(result.state).toBeNull()
    expect(seen.map((s) => s.url)).not.toContain(`${ITEM}:publish`)
  })

  it('waits for an upload the store is still processing', async () => {
    storeReplies({
      [`/upload${ITEM}:upload`]: [{ status: 200, body: { uploadState: 'IN_PROGRESS' } }],
      [`${ITEM}:fetchStatus`]: [
        { status: 200, body: { lastAsyncUploadState: 'IN_PROGRESS' } },
        { status: 200, body: { lastAsyncUploadState: 'SUCCEEDED' } }
      ]
    })
    const result = await releaseToChromeStore(client(), {
      zip,
      mode: 'publish',
      poll: { attempts: 5, delayMs: 1 }
    })
    expect(result.state).toBe('PENDING_REVIEW')
    expect(seen.filter((s) => s.url.endsWith(':fetchStatus'))).toHaveLength(2)
  })

  it('fails without publishing when the upload fails', async () => {
    storeReplies({
      [`/upload${ITEM}:upload`]: [{ status: 200, body: { uploadState: 'FAILED' } }]
    })
    await expect(releaseToChromeStore(client(), { zip, mode: 'publish' })).rejects.toThrow(
      /state FAILED/
    )
    expect(seen.map((s) => s.url)).not.toContain(`${ITEM}:publish`)
  })

  it('gives up when processing never settles', async () => {
    storeReplies({
      [`/upload${ITEM}:upload`]: [{ status: 200, body: { uploadState: 'IN_PROGRESS' } }],
      [`${ITEM}:fetchStatus`]: [
        { status: 200, body: { lastAsyncUploadState: 'IN_PROGRESS' } },
        { status: 200, body: { lastAsyncUploadState: 'IN_PROGRESS' } }
      ]
    })
    await expect(
      releaseToChromeStore(client(), { zip, mode: 'publish', poll: { attempts: 2, delayMs: 1 } })
    ).rejects.toThrow(/state IN_PROGRESS/)
  })

  it('surfaces the store error message, never the token', async () => {
    storeReplies({
      [`/upload${ITEM}:upload`]: [
        { status: 400, body: { error: { message: 'Version must be greater' } } }
      ]
    })
    const failure = releaseToChromeStore(client(), { zip, mode: 'publish' })
    await expect(failure).rejects.toThrow('Upload failed: HTTP 400 Version must be greater')
    await expect(failure).rejects.not.toThrow(/at-1/)
  })

  it('reports a rejected refresh token', async () => {
    replies = {
      '/token': [{ status: 400, body: { error: 'invalid_grant', error_description: 'Bad' } }]
    }
    await expect(releaseToChromeStore(client(), { zip, mode: 'publish' })).rejects.toThrow(
      'Access token failed: HTTP 400 Bad'
    )
  })

  it('reports a token response with no access token', async () => {
    replies = { '/token': [{ status: 200, body: {} }] }
    await expect(client().getAccessToken()).rejects.toThrow(/no access_token/)
  })

  const exchange = () =>
    exchangeCode(
      {
        settings: readStoreSettings(SETTINGS_ENV),
        code: 'code-1',
        redirectUri: 'http://127.0.0.1:1/cb'
      },
      { tokenUrl: `${base}/token` }
    )

  it('trades a consent code for a refresh token', async () => {
    replies = { '/token': [{ status: 200, body: { access_token: 'at', refresh_token: 'rt-1' } }] }
    await expect(exchange()).resolves.toBe('rt-1')
    expect(Object.fromEntries(new URLSearchParams(seen[0]?.body))).toEqual({
      client_id: 'client-1',
      client_secret: 'secret-1',
      code: 'code-1',
      redirect_uri: 'http://127.0.0.1:1/cb',
      grant_type: 'authorization_code'
    })
  })

  it('fails when Google returns no refresh token', async () => {
    replies = { '/token': [{ status: 200, body: { access_token: 'at' } }] }
    await expect(exchange()).rejects.toThrow(/no refresh_token/)
  })

  it('reports a rejected code', async () => {
    replies = { '/token': [{ status: 400, body: { error: 'invalid_grant' } }] }
    await expect(exchange()).rejects.toThrow('Code exchange failed: HTTP 400 invalid_grant')
  })
})
