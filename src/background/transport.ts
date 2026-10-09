// The worker transport reads the selected desktop address, then uses the HTTP transport.
import type { Transport } from '@shared/gateway/client'
import browser from 'webextension-polyfill'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'
import { configuredGateway, gatewayRequestUrl } from '@shared/gateway/endpoint'
import { fetchTransport as httpTransport } from '@shared/gateway/fetch-transport'

export async function gatewayAddress(): Promise<string> {
  const prefs = parsePrefs((await browser.storage.local.get(PREFS_KEY))[PREFS_KEY])
  return configuredGateway(prefs.desktopAddress)
}

export const fetchTransport: Transport = {
  async request(url, init) {
    return httpTransport.request(gatewayRequestUrl(url, await gatewayAddress()), init)
  }
}
