import { describe, expect, it } from 'vitest'
import { DEFAULT_GATEWAY } from './client'
import { configuredGateway, desktopEndpoint, gatewayHost, gatewayRequestUrl } from './endpoint'

describe('desktop address routing', () => {
  it.each([
    [undefined, new URL(DEFAULT_GATEWAY).host],
    ['100.100.12.42:7878', '100.100.12.42:7878'],
    ['invalid/path', new URL(DEFAULT_GATEWAY).host]
  ])('shows the configured host for %s', (address, expected) => {
    expect(gatewayHost(address)).toBe(expected)
  })

  it.each([
    ['100.100.12.42', 'http://100.100.12.42:7878/v1'],
    ['192.168.1.20:9000', 'http://192.168.1.20:9000/v1'],
    [' desktop.tailnet.ts.net ', 'http://desktop.tailnet.ts.net:7878/v1'],
    ['http://localhost:7878/v1/', DEFAULT_GATEWAY.replace('127.0.0.1', 'localhost')],
    ['https://desktop.tailnet.ts.net', 'https://desktop.tailnet.ts.net/v1'],
    ['http://192.168.1.20', 'http://192.168.1.20/v1']
  ])('uses the gateway path for %s', (input, expected) => {
    expect(desktopEndpoint(input)).toBe(expected)
  })

  it.each([
    undefined,
    7878,
    '',
    'http://',
    'ftp://desktop',
    'http://user:secret@desktop',
    'desktop/chat',
    'desktop?token=secret',
    'desktop#section',
    '0.0.0.0',
    '[::]'
  ])('rejects an invalid desktop address: %s', (input) => {
    expect(desktopEndpoint(input)).toBeNull()
  })

  it('uses the local desktop when no valid address is saved', () => {
    expect(configuredGateway()).toBe(DEFAULT_GATEWAY)
    expect(configuredGateway('invalid/path')).toBe(DEFAULT_GATEWAY)
  })

  it.each(['/models', '/chat/completions', '/extension/rpc', '/audio/speech'])(
    'sends %s to the selected desktop',
    (path) => {
      expect(gatewayRequestUrl(`${DEFAULT_GATEWAY}${path}`, '100.100.12.42:7878')).toBe(
        `http://100.100.12.42:7878/v1${path}`
      )
    }
  )

  it('keeps the default destination for an unchanged setup', () => {
    expect(gatewayRequestUrl(`${DEFAULT_GATEWAY}/models`)).toBe(`${DEFAULT_GATEWAY}/models`)
  })

  it('refuses requests outside the gateway', () => {
    expect(() => gatewayRequestUrl('https://other.example/models')).toThrow(
      'Not a desktop gateway request.'
    )
  })
})
