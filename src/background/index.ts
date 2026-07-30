// Background service worker — the ONLY component that touches the network.
//
// Deliberately a SHELL: it wires browser.* events to logic that lives in src/shared/**
// and holds no decisions of its own. That is why it is excluded from coverage in
// vitest.config.ts and covered by the Playwright e2e instead. If a branch appears here,
// it belongs in shared/ with a unit test — do not let this file grow logic.

import browser from 'webextension-polyfill'
import { GatewayClient, type Transport } from '@shared/gateway/client'
import { envelope, parseRequest } from '@shared/messaging/contracts'

const fetchTransport: Transport = {
  async request(url, init) {
    const res = await fetch(url, init)
    return {
      ok: res.ok,
      status: res.status,
      text: () => res.text(),
      async *stream() {
        const reader = res.body?.getReader()
        if (!reader) {
          return
        }
        const decoder = new TextDecoder()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) {
            return
          }
          yield decoder.decode(value, { stream: true })
        }
      }
    }
  }
}

const client = new GatewayClient(fetchTransport)

browser.runtime.onMessage.addListener(async (raw: unknown) => {
  const req = parseRequest(raw)
  if (!req) {
    return undefined
  }

  if (req.type === 'probe' || req.type === 'listModels') {
    return envelope(await client.probe())
  }

  return undefined
})
