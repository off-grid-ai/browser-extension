#!/usr/bin/env node
// Stamp the beta identity on a finished build and zip it. Run in the checkout of the ref under
// test, after `npm run build`. The ref does not need to know about betas.
//
// Env: BETA_REF (shown in the notes), RUN_NUMBER. Writes dist/packages/offgrid-ai-beta-*.zip,
// dist/beta-notes.md, and version, label, tag and sha to $GITHUB_OUTPUT.

import { execFileSync } from 'node:child_process'
import console from 'node:console'
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { packageTarget, RELEASE_TARGETS } from '../../scripts/release.shared.mjs'
import {
  betaManifest,
  betaNotes,
  betaPackageName,
  betaVersion,
  latestStableTag
} from './beta.shared.mjs'

const root = process.cwd()
const distDir = resolve(root, 'dist')
const outDir = resolve(distDir, 'packages')
const { BETA_REF = 'HEAD', RUN_NUMBER = '', GITHUB_OUTPUT } = process.env

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const lines = (text) => text.split('\n').filter(Boolean)
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

try {
  const tags = lines(git('tag', '--list', 'v*'))
  const { version, label, tag } = betaVersion({
    refVersion: readJson(resolve(root, 'package.json')).version,
    tags,
    run: RUN_NUMBER
  })

  for (const target of RELEASE_TARGETS) {
    const path = resolve(distDir, target, 'manifest.json')
    const manifest = betaManifest(readJson(path), { target, version, label })
    writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`)
    const { zipPath, sha256 } = packageTarget({ distDir, outDir, target, version })
    const name = betaPackageName(target, version)
    renameSync(zipPath, resolve(outDir, name))
    console.warn(`[beta] ${name}  sha256 ${sha256}`)
  }

  const sha = git('rev-parse', 'HEAD')
  const since = latestStableTag(tags)
  const subjects = lines(
    git('log', '--no-merges', '--format=%s', since ? `${since}..HEAD` : 'HEAD')
  )
  writeFileSync(
    resolve(distDir, 'beta-notes.md'),
    betaNotes({ ref: BETA_REF, sha, since, subjects })
  )

  const outputs = `version=${version}\nlabel=${label}\ntag=${tag}\nsha=${sha}\n`
  if (GITHUB_OUTPUT) {
    appendFileSync(GITHUB_OUTPUT, outputs)
  }
  console.warn(`[beta] ${outputs}`)
} catch (error) {
  console.error(`[beta] ${error.message}`)
  process.exit(1)
}
