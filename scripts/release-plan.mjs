#!/usr/bin/env node
// Decide whether a push to main makes a release, and which version part to bump.
// The release workflow calls this; the decisions live in release.shared.mjs.
//
// Env: BASE_SHA, HEAD_SHA (the push range), PR_LABELS (JSON array of label names).
// Writes release=true|false and bump=patch|minor|major to $GITHUB_OUTPUT (or stdout).

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { bumpType, changesExtension, isCommitSha, parseLabels } from './release.shared.mjs'

const { BASE_SHA = '', HEAD_SHA = '', PR_LABELS = '[]', GITHUB_OUTPUT } = process.env

function changedPaths() {
  // A new branch, a force push or a malformed id has no usable range: treat it as a change.
  if (!isCommitSha(BASE_SHA) || !isCommitSha(HEAD_SHA) || /^0+$/.test(BASE_SHA)) {
    return null
  }
  return execFileSync('git', ['diff', '--name-only', BASE_SHA, HEAD_SHA], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
}

const paths = changedPaths()
const release = paths === null || changesExtension(paths)
const bump = bumpType(parseLabels(PR_LABELS))
const lines = `release=${release}\nbump=${bump}\n`

if (GITHUB_OUTPUT) {
  appendFileSync(GITHUB_OUTPUT, lines)
}
console.warn(`[release-plan] ${paths ? `${paths.length} changed files` : 'no base'}; ${lines}`)
