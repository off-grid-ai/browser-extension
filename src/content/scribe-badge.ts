// Scribe's badge in the page: its state in the ui-library's terms, the tone glyph, and what a
// press on it opens (the all-sites ask once, the first issue, or a rewrite). A shell, excluded
// from coverage.

import browser from 'webextension-polyfill'
import type { FieldBadgeProps } from '@offgrid/operator-ui/scribe'
import { badgeStateFor, glyphTone } from '@shared/writing/badge'
import { IMPROVE, SCRIBE_ACCESS_PATH, SOFTER, type RewriteParts } from '@shared/writing/contracts'
import type { Issue } from '@shared/writing/issue'
import type { Anchor, ScribeContext, ScribeKit } from './scribe-context'

const ACCESS_ASKED_KEY = 'offgrid.scribe.access-asked.v1'

export interface BadgeActions {
  openIssue(issue: Issue): void
  rewrite(parts: RewriteParts, anchor: Anchor): void
  setSite(off: boolean): void
}

export function createBadge(ctx: ScribeContext, kit: ScribeKit, act: BadgeActions) {
  const { close, show, badgeAt, openDesktop, site } = kit
  const { openIssue, rewrite, setSite } = act
  let accessAsked = false
  void browser.storage.local
    .get(ACCESS_ASKED_KEY)
    .then((v) => (accessAsked = v[ACCESS_ASKED_KEY] === true))
    .catch(() => undefined)

  const askAccess = (): boolean => {
    if (accessAsked || ctx.state?.state !== 'on' || ctx.state.allSites) {
      return false
    }
    accessAsked = true
    void browser.storage.local.set({ [ACCESS_ASKED_KEY]: true }).catch(() => undefined)
    const frame = browser.runtime.getURL(SCRIBE_ACCESS_PATH)
    show({
      key: 'access',
      anchor: badgeAt,
      body: () => ({ kind: 'access', frame, onClose: close })
    })
    return true
  }

  const onBadgeOpen = () => {
    if (ctx.card) {
      close()
      return
    }
    if (askAccess()) {
      return
    }
    const first = ctx.issues[0]
    if (first) {
      openIssue(first)
    } else {
      rewrite(IMPROVE, badgeAt)
    }
  }

  const badgeProps = (): FieldBadgeProps | null => {
    const state = badgeStateFor({
      state: ctx.state,
      count: ctx.issues.length,
      modelLoading: ctx.modelLoading,
      site
    })
    if (!state) {
      return null
    }
    const tone = state.kind === 'ready' ? glyphTone(ctx.tone?.label) : undefined
    return {
      state,
      ...(tone ? { tone } : {}),
      onOpen: onBadgeOpen,
      // A harsh draft gets a one-tap softer version. It never blocks sending.
      onTone: () => (ctx.tone?.harsh ? rewrite(SOFTER, badgeAt) : undefined),
      onAction: () => (state.kind === 'off' ? setSite(false) : openDesktop())
    }
  }

  return badgeProps
}
