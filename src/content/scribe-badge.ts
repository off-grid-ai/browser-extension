// Scribe's badge in the page: its state in the ui-library's terms, the tone glyph, and what a
// press on it opens (the all-sites ask once, the first issue, or a rewrite). A shell, excluded
// from coverage.

import browser from 'webextension-polyfill'
import type { FieldBadgeProps, FieldBadgeState, ScribeTone } from '@offgrid/operator-ui/scribe'
import { SCRIBE_ACCESS_PATH, type RewriteMode } from '@shared/writing/contracts'
import type { Issue } from '@shared/writing/issue'
import type { Anchor, ScribeContext, ScribeKit } from './scribe-context'

const ACCESS_ASKED_KEY = 'offgrid.scribe.access-asked.v1'
const TONES: readonly string[] = ['neutral', 'friendly', 'confident', 'formal', 'casual', 'harsh']

/** The ui-library's six tones; the engine's "hesitant" reads as neutral on the glyph. */
function glyphTone(label: string | undefined): ScribeTone | undefined {
  if (!label) {
    return undefined
  }
  return TONES.includes(label) ? (label as ScribeTone) : 'neutral'
}

export interface BadgeActions {
  openIssue(issue: Issue): void
  rewrite(mode: RewriteMode, anchor: Anchor): void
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
      rewrite('improve', badgeAt)
    }
  }

  /** The badge for the field now, in the ui-library's states. Null: draw no badge. */
  const badgeState = (): FieldBadgeState | null => {
    const s = ctx.state
    // Writing help is Pro: without it, no badge at all (the teaser is held in the plan).
    if (!s || (s.state === 'away' && s.reason === 'pro_required')) {
      return null
    }
    if (s.state === 'off') {
      return { kind: 'off', site }
    }
    if (s.state === 'away') {
      return { kind: 'desktop-offline' }
    }
    return ctx.modelLoading
      ? { kind: 'model-loading' }
      : { kind: 'ready', count: ctx.issues.length }
  }

  const badgeProps = (): FieldBadgeProps | null => {
    const state = badgeState()
    if (!state) {
      return null
    }
    const tone = state.kind === 'ready' ? glyphTone(ctx.tone?.label) : undefined
    return {
      state,
      ...(tone ? { tone } : {}),
      onOpen: onBadgeOpen,
      // A harsh draft gets a one-tap softer version. It never blocks sending.
      onTone: () => (ctx.tone?.harsh ? rewrite('softer', badgeAt) : undefined),
      onAction: () => (state.kind === 'off' ? setSite(false) : openDesktop())
    }
  }

  return badgeProps
}
