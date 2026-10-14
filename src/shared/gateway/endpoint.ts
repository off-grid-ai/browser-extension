import { DEFAULT_GATEWAY } from './client'

/** A desktop address, with the gateway path fixed so every client uses the same endpoint. */
export function desktopEndpoint(input: unknown): string | null {
  if (typeof input !== 'string' || !input.trim()) {
    return null
  }
  try {
    const value = input.trim()
    const url = new URL(value.includes('://') ? value : `http://${value}`)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !['/', '/v1', '/v1/'].includes(url.pathname) ||
      ['0.0.0.0', '[::]'].includes(url.hostname)
    ) {
      return null
    }
    if (!url.port && !value.includes('://')) {
      url.port = '7878'
    }
    return `${url.origin}/v1`
  } catch {
    return null
  }
}

export function configuredGateway(address?: string): string {
  return desktopEndpoint(address) ?? DEFAULT_GATEWAY
}

/** The host and port the panel looks for Desktop at, for display. */
export function gatewayHost(address?: string): string {
  return new URL(configuredGateway(address)).host
}

/** Rebase only gateway calls; a caller cannot use the transport to forward another URL. */
export function gatewayRequestUrl(url: string, address?: string): string {
  if (!url.startsWith(`${DEFAULT_GATEWAY}/`)) {
    throw new Error('Not a desktop gateway request.')
  }
  return `${configuredGateway(address)}${url.slice(DEFAULT_GATEWAY.length)}`
}
