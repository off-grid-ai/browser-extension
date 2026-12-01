import { describe, expect, it } from 'vitest'
import { envelope } from '../messaging/contracts'
import { catalogRequest, parseCatalogRequest } from './catalog-request'

describe('parseCatalogRequest', () => {
  it('reads a request for a shipped locale', () => {
    expect(parseCatalogRequest(envelope(catalogRequest('hi')))).toEqual({
      type: 'i18n.catalog',
      code: 'hi'
    })
  })

  it('refuses a locale the extension does not ship', () => {
    expect(parseCatalogRequest(envelope(catalogRequest('xx')))).toBeNull()
  })

  it('refuses anything that is not our envelope', () => {
    expect(parseCatalogRequest({ type: 'i18n.catalog', code: 'hi' })).toBeNull()
    expect(parseCatalogRequest(envelope({ type: 'inline.matches' }))).toBeNull()
    expect(parseCatalogRequest(null)).toBeNull()
  })
})
