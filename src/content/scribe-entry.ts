// Scribe's own bundle, injected by the worker into one frame once a text box there is focused
// (./scribe-loader.ts). Built as its own IIFE (vite.content.config.ts, SCRIBE=1). A shell,
// behaviour-tested.

import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import { parseScribeApply } from '@shared/writing/panel-contracts'
import { applyScribeChange, startScribe } from './scribe'
import { startPageLanguage } from './page-language'

const FLAG = '__offgridScribeReady'
const self_ = globalThis as unknown as Record<string, boolean>

if (!self_[FLAG]) {
  self_[FLAG] = true
  void startPageLanguage()
  startScribe()
  // A fix from the side panel's writing review, for the field it was read from.
  browser.runtime.onMessage.addListener((raw: unknown) => {
    const apply = parseScribeApply(raw)
    return apply ? Promise.resolve(envelope(applyScribeChange(apply.change))) : undefined
  })
}
